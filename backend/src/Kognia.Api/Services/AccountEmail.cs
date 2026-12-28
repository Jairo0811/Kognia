using System.Net;
using System.Net.Mail;

namespace Kognia.Api.Services;

// SMTP is opt-in. Development can use the local console to complete the demo flow.
public sealed class AccountEmail(IConfiguration configuration, IWebHostEnvironment environment, ILogger<AccountEmail> logger)
{
    private string? Host => configuration["Email:Host"];
    private string? From => configuration["Email:From"];
    private string? PublicUrl => configuration["Email:PublicUrl"];

    public bool IsAvailable => environment.IsDevelopment() || environment.IsEnvironment("Testing") ||
        (!string.IsNullOrWhiteSpace(Host) && !string.IsNullOrWhiteSpace(From) &&
         Uri.TryCreate(PublicUrl, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps);

    public Task ConfirmAsync(string email, string userId, string token) =>
        SendAsync(email, "Confirma tu correo en Kognia", "/confirm-email", $"userId={Uri.EscapeDataString(userId)}&token={Uri.EscapeDataString(token)}");

    public Task ResetAsync(string email, string token) =>
        SendAsync(email, "Restablece tu contraseña de Kognia", "/reset-password", $"email={Uri.EscapeDataString(email)}&token={Uri.EscapeDataString(token)}");

    private async Task SendAsync(string email, string subject, string path, string query)
    {
        if (environment.IsEnvironment("Testing")) return;
        var link = $"{(PublicUrl ?? "http://localhost:5173").TrimEnd('/')}{path}#{query}";
        if (environment.IsDevelopment() && string.IsNullOrWhiteSpace(Host))
        {
            logger.LogInformation("Development-only account link: {Link}", link);
            return;
        }
        using var message = new MailMessage(From!, email, subject,
            $"Abre este enlace para continuar: {link}\nSi no solicitaste este cambio, ignora este mensaje.");
        using var client = new SmtpClient(Host!, configuration.GetValue("Email:Port", 587))
        {
            EnableSsl = true,
            UseDefaultCredentials = false,
            Credentials = new NetworkCredential(configuration["Email:Username"], configuration["Email:Password"]),
            Timeout = 15000
        };
        await client.SendMailAsync(message).WaitAsync(TimeSpan.FromSeconds(15));
    }
}
