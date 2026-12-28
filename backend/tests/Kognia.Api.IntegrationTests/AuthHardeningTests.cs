using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kognia.Api.Contracts.Auth;
using Kognia.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Kognia.Api.IntegrationTests;

public sealed class AuthHardeningTests(KogniaApiFactory factory) : IClassFixture<KogniaApiFactory>
{
    private const string Password = "Kognia!2026";

    [Fact]
    public async Task Refresh_rotates_token_and_logout_revokes_replacement()
    {
        using var client = factory.CreateClient();
        var email = await CreateConfirmedUserAsync();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { email, password = Password });
        login.EnsureSuccessStatusCode();
        var initial = (await login.Content.ReadFromJsonAsync<AuthResponse>())!;

        var refresh = await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken = initial.RefreshToken });
        refresh.EnsureSuccessStatusCode();
        var updated = (await refresh.Content.ReadFromJsonAsync<AuthResponse>())!;
        Assert.NotEqual(initial.RefreshToken, updated.RefreshToken);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken = initial.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/auth/logout", new { refreshToken = updated.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/auth/logout", new { refreshToken = updated.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/refresh", new { refreshToken = updated.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Repeated_failed_login_locks_account()
    {
        using var client = factory.CreateClient();
        var email = await CreateConfirmedUserAsync();
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/login", new { email, password = "incorrect" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/login", new { email, password = Password })).StatusCode);
    }

    [Fact]
    public async Task Student_cannot_access_instructor_or_admin_analytics()
    {
        using var client = factory.CreateClient();
        var email = await CreateConfirmedUserAsync();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { email, password = Password });
        login.EnsureSuccessStatusCode();
        var session = (await login.Content.ReadFromJsonAsync<AuthResponse>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/analytics/instructor")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/analytics/admin")).StatusCode);
    }

    private async Task<string> CreateConfirmedUserAsync()
    {
        using var scope = factory.Services.CreateScope();
        var manager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var email = $"hardening-{Guid.NewGuid():N}@kognia.test";
        var user = new ApplicationUser { UserName = email, Email = email, EmailConfirmed = true, FirstName = "Test", LastName = "Student" };
        Assert.True((await manager.CreateAsync(user, Password)).Succeeded);
        Assert.True((await manager.AddToRoleAsync(user, "Student")).Succeeded);
        return email;
    }
}
