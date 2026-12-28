using System.Security.Claims;
using Kognia.Api.Contracts.Auth;
using Kognia.Api.Services;
using System.Net.Mail;
using Kognia.Infrastructure.Identity;
using Kognia.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kognia.Api.Endpoints;

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth").WithTags("Identity");

        group.MapPost("/register", RegisterAsync).RequireRateLimiting("auth");
        group.MapPost("/login", LoginAsync).RequireRateLimiting("auth");
        group.MapPost("/refresh", RefreshAsync).RequireRateLimiting("auth");
        group.MapPost("/confirm-email", ConfirmEmailAsync).RequireRateLimiting("auth");
        group.MapPost("/forgot-password", ForgotPasswordAsync).RequireRateLimiting("auth");
        group.MapPost("/reset-password", ResetPasswordAsync).RequireRateLimiting("auth");
        group.MapPost("/logout", LogoutAsync);
        group.MapPost("/resend-confirmation", ResendConfirmationAsync).RequireRateLimiting("auth");
        group.MapGet("/me", MeAsync).RequireAuthorization();

        return app;
    }

    private static async Task<IResult> RegisterAsync(
        RegisterRequest request,
        UserManager<ApplicationUser> userManager,
        AccountEmail mail,
        ILogger<AuthEndpointMarker> logger)
    {
        if (!mail.IsAvailable) return EmailUnavailable();
        if (string.IsNullOrWhiteSpace(request.FirstName) || string.IsNullOrWhiteSpace(request.LastName) ||
            string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password) ||
            !MailAddress.TryCreate(request.Email.Trim(), out _))
            return Results.BadRequest(new { message = "Invalid registration." });
        var email = request.Email.Trim().ToLowerInvariant();
        if (await userManager.FindByEmailAsync(email) is not null)
            return Results.Conflict(new { message = "An account with this email already exists." });

        var user = new ApplicationUser
        {
            UserName = email,
            Email = email,
            FirstName = request.FirstName.Trim(),
            LastName = request.LastName.Trim()
        };

        var result = await userManager.CreateAsync(user, request.Password);
        if (!result.Succeeded)
            return Results.ValidationProblem(result.Errors.ToDictionary(x => x.Code, x => new[] { x.Description }));

        var roleResult = await userManager.AddToRoleAsync(user, "Student");
        if (!roleResult.Succeeded)
        {
            await userManager.DeleteAsync(user);
            return Results.Problem("Account provisioning failed.");
        }
        var token = await userManager.GenerateEmailConfirmationTokenAsync(user);
        try { await mail.ConfirmAsync(email, user.Id, token); }
        catch (Exception)
        {
            logger.LogWarning("Confirmation delivery failed for user {UserId}.", user.Id);
            return EmailUnavailable();
        }

        return Results.Created($"/api/auth/users/{user.Id}", new
        {
            user.Id,
            user.Email,
            message = "Account created. Email confirmation is required before sign in."
        });
    }

    private static async Task<IResult> LoginAsync(
        LoginRequest request,
        UserManager<ApplicationUser> userManager,
        JwtTokenService tokenService,
        KogniaDbContext db,
        IOptions<JwtOptions> jwtOptions)
    {
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password))
            return Results.Unauthorized();
        var user = await userManager.FindByEmailAsync(request.Email.Trim().ToLowerInvariant());
        if (user is null || await userManager.IsLockedOutAsync(user)) return Results.Unauthorized();
        if (!await userManager.CheckPasswordAsync(user, request.Password))
        {
            await userManager.AccessFailedAsync(user);
            return Results.Unauthorized();
        }
        await userManager.ResetAccessFailedCountAsync(user);

        if (!await userManager.IsEmailConfirmedAsync(user))
            return Results.Json(new { message = "Email confirmation is required." }, statusCode: StatusCodes.Status403Forbidden);

        return Results.Ok(await IssueTokensAsync(user, userManager, tokenService, db, jwtOptions.Value));
    }

    private static async Task<IResult> RefreshAsync(
        RefreshRequest request,
        UserManager<ApplicationUser> userManager,
        JwtTokenService tokenService,
        KogniaDbContext db,
        IOptions<JwtOptions> jwtOptions)
    {
        if (string.IsNullOrWhiteSpace(request.RefreshToken)) return Results.Unauthorized();
        var hash = JwtTokenService.HashRefreshToken(request.RefreshToken);
        var stored = await db.RefreshTokens.SingleOrDefaultAsync(x => x.TokenHash == hash);
        if (stored is null || !stored.IsActive)
            return Results.Unauthorized();

        var user = await userManager.FindByIdAsync(stored.UserId);
        if (user is null || !await userManager.IsEmailConfirmedAsync(user) || await userManager.IsLockedOutAsync(user))
            return Results.Unauthorized();

        stored.RevokedAtUtc = DateTimeOffset.UtcNow;
        try { return Results.Ok(await IssueTokensAsync(user, userManager, tokenService, db, jwtOptions.Value)); }
        catch (DbUpdateConcurrencyException) { return Results.Unauthorized(); }
    }

    private static async Task<IResult> LogoutAsync(RefreshRequest request, KogniaDbContext db)
    {
        if (!string.IsNullOrWhiteSpace(request.RefreshToken))
        {
            var hash = JwtTokenService.HashRefreshToken(request.RefreshToken);
            var stored = await db.RefreshTokens.SingleOrDefaultAsync(x => x.TokenHash == hash);
            if (stored is not null && stored.IsActive)
            {
                stored.RevokedAtUtc = DateTimeOffset.UtcNow;
                try { await db.SaveChangesAsync(); }
                catch (DbUpdateConcurrencyException) { /* Already revoked. */ }
            }
        }
        return Results.NoContent();
    }

    private static IResult EmailUnavailable() =>
        Results.Problem("Account email service is unavailable.", statusCode: StatusCodes.Status503ServiceUnavailable);

    private static async Task<IResult> ResendConfirmationAsync(ForgotPasswordRequest request,
        UserManager<ApplicationUser> userManager, AccountEmail mail, ILogger<AuthEndpointMarker> logger)
    {
        if (!mail.IsAvailable) return EmailUnavailable();
        if (!string.IsNullOrWhiteSpace(request.Email))
        {
            var user = await userManager.FindByEmailAsync(request.Email.Trim().ToLowerInvariant());
            if (user is not null && !await userManager.IsEmailConfirmedAsync(user))
            {
                try { await mail.ConfirmAsync(user.Email!, user.Id, await userManager.GenerateEmailConfirmationTokenAsync(user)); }
                catch (Exception) { logger.LogWarning("Confirmation delivery failed for user {UserId}.", user.Id); }
            }
        }
        return Results.Accepted(value: new { message = "If eligible, confirmation instructions will be sent." });
    }

    private static async Task<IResult> ConfirmEmailAsync(ConfirmEmailRequest request, UserManager<ApplicationUser> userManager)
    {
        if (string.IsNullOrWhiteSpace(request.UserId) || string.IsNullOrWhiteSpace(request.Token)) return Results.BadRequest();
        var user = await userManager.FindByIdAsync(request.UserId);
        if (user is null) return Results.BadRequest(new { message = "Invalid confirmation request." });

        var result = await userManager.ConfirmEmailAsync(user, request.Token);
        return result.Succeeded
            ? Results.Ok(new { message = "Email confirmed." })
            : Results.ValidationProblem(result.Errors.ToDictionary(x => x.Code, x => new[] { x.Description }));
    }

    private static async Task<IResult> ForgotPasswordAsync(
        ForgotPasswordRequest request,
        UserManager<ApplicationUser> userManager,
        AccountEmail mail,
        ILogger<AuthEndpointMarker> logger)
    {
        if (!mail.IsAvailable) return EmailUnavailable();
        if (string.IsNullOrWhiteSpace(request.Email)) return Results.BadRequest();
        var user = await userManager.FindByEmailAsync(request.Email.Trim().ToLowerInvariant());
        if (user is not null && await userManager.IsEmailConfirmedAsync(user))
        {
            var token = await userManager.GeneratePasswordResetTokenAsync(user);
            try { await mail.ResetAsync(user.Email!, token); }
            catch (Exception) { logger.LogWarning("Password reset delivery failed for user {UserId}.", user.Id); }
        }

        return Results.Accepted(value: new { message = "If the account exists, password reset instructions will be sent." });
    }

    private static async Task<IResult> ResetPasswordAsync(ResetPasswordRequest request, UserManager<ApplicationUser> userManager, KogniaDbContext db)
    {
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Token) ||
            string.IsNullOrWhiteSpace(request.NewPassword)) return Results.BadRequest();
        var user = await userManager.FindByEmailAsync(request.Email.Trim().ToLowerInvariant());
        if (user is null) return Results.BadRequest(new { message = "Invalid password reset request." });

        var result = await userManager.ResetPasswordAsync(user, request.Token, request.NewPassword);
        if (!result.Succeeded)
            return Results.ValidationProblem(result.Errors.ToDictionary(x => x.Code, x => new[] { x.Description }));
        var tokens = await db.RefreshTokens.Where(x => x.UserId == user.Id && x.RevokedAtUtc == null).ToListAsync();
        foreach (var token in tokens) token.RevokedAtUtc = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        return Results.Ok(new { message = "Password updated." });
    }

    private static async Task<IResult> MeAsync(ClaimsPrincipal principal, UserManager<ApplicationUser> userManager)
    {
        var user = await userManager.GetUserAsync(principal);
        if (user is null) return Results.Unauthorized();
        var roles = await userManager.GetRolesAsync(user);

        return Results.Ok(new
        {
            user.Id,
            user.Email,
            user.FirstName,
            user.LastName,
            Roles = roles
        });
    }

    private static async Task<AuthResponse> IssueTokensAsync(
        ApplicationUser user,
        UserManager<ApplicationUser> userManager,
        JwtTokenService tokenService,
        KogniaDbContext db,
        JwtOptions options)
    {
        var (accessToken, expiresAt) = await tokenService.CreateAccessTokenAsync(user);
        var refreshToken = tokenService.CreateRefreshToken();

        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = JwtTokenService.HashRefreshToken(refreshToken),
            ExpiresAtUtc = DateTimeOffset.UtcNow.AddDays(options.RefreshTokenDays)
        });
        await db.SaveChangesAsync();

        var roles = await userManager.GetRolesAsync(user);
        return new AuthResponse(accessToken, refreshToken, expiresAt, user.Id, user.Email ?? string.Empty, roles.ToArray());
    }

    public sealed class AuthEndpointMarker;
}
