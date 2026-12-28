using Xunit;

namespace Kognia.ArchitectureTests;

public sealed class SmokeTests
{
    [Fact]
    public void Domain_does_not_depend_on_other_Kognia_layers_or_EF()
    {
        var references = typeof(Kognia.Domain.AssemblyReference).Assembly.GetReferencedAssemblies();
        Assert.DoesNotContain(references, reference =>
            reference.Name?.StartsWith("Kognia.") == true ||
            reference.Name?.StartsWith("Microsoft.EntityFrameworkCore") == true ||
            reference.Name?.StartsWith("Microsoft.AspNetCore") == true);
    }

    [Fact]
    public void DomainAssembly_ShouldBeLoadable()
    {
        var assembly = typeof(Kognia.Domain.AssemblyReference).Assembly;

        Assert.Equal("Kognia.Domain", assembly.GetName().Name);
    }
}
