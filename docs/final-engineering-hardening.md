# Final Engineering Hardening

Base: `main` (81b68eadf49cb6664689361dc2772aff2b02ade8). Se revisaron las 21 ramas y los PR #1–#20: 18 fusionados, dos cerrados sin fusionar (#4 y #12), ninguno abierto. El PR #18 de certificados está fusionado. El trabajo se entrega únicamente en `chore/final-engineering-hardening`, en PR hacia `main`, sin merge automático.

## Matriz de las doce áreas

| Área | Entrega | Validación pendiente |
|---|---|---|
| 1. Sesión y autenticación | Renovación anticipada y ante 401 (una vez), single-flight y Web Locks, revocación, sincronización entre pestañas, no reaparición tras logout | CI y pruebas de integración |
| 2. Identidad y seguridad | Bloqueo tras 5 intentos, límite de auth, concurrencia optimista para revocación, validaciones, errores API seguros | Pruebas .NET y SQL reales |
| 3. Confirmación y recuperación | SMTP con STARTTLS configurable, confirmación, reenvío y restablecimiento desde frontend; no se registran secretos de tokens en producción | Credenciales, DNS, entregabilidad y persistencia de claves |
| 4. Navegación y roles | Rutas privadas y roles visibles, actualización reactiva de navegación, retirada de rutas duplicadas de certificados sin cambiar las rutas efectivas | Smoke tests y permisos reales |
| 5. Home y catálogo | Datos publicados de API; sin ratings o volumen inventados, búsqueda, estados vacío/error/carga | Catálogo real y pruebas de API |
| 6. Dashboard y UX | Saludo de perfil, reintento y estados distinguibles, accesibilidad básica (ID único y feedback) | Recorrido con usuarios reales |
| 7. Cobros | Pago sandbox solo en Development/Testing; checkout pagado en producción falla con 503 sin generar pago pendiente; opción deshabilitada en UI | Proveedor real, webhooks/idempotencia, pruebas financieras |
| 8. Marca y rendimiento | Favicon de 64 px derivado del isotipo oficial, originales intactos; caché de assets Vite con nombre hash; instalación determinista | Perfil de rendimiento y accesibilidad completos |
| 9. Backend QA | Pruebas de rotación, replay, revocación, lockout, roles y dependencias de dominio | SDK .NET 10 y CI |
| 10. Frontend QA | Tests unitarios sin dependencias extras; cuatro smoke tests Playwright contra API simulada | Navegador real en CI; prueba integral con API/SQL |
| 11. CI y despliegue | npm ci, caché lockfile, gates de pruebas, Compose con healthcheck SQL y volumen de claves, .dockerignore y plantilla de secretos | Docker/Compose, publicación de imágenes, HTTPS y backups |
| 12. Documentación y cierre | README y créditos académicos corregidos, configuración, restricciones, pasos de verificación | CI verde, revisión humana y verificación de entorno |

## Certificados congelados

No se cambian documentos TSX/CSS de certificado, imágenes oficiales originales, modelo/migración de certificados, endpoints de emisión/verificación, diseño de impresión, ni estilos compartidos. Se conserva la navegación efectiva de las cuatro rutas del portal de certificados. El favicon es un archivo adicional. El cliente HTTP compartido mejora la sesión; la verificación pública de certificados no requiere token. Se mantiene la prueba existente de emisión y verificación. No se certifica paridad visual/PDF nueva sin ejecutar el entorno.

## Configuración y operación

- Desarrollo: `docker compose up -d`, `dotnet run --project backend/src/Kognia.Api`, `cd frontend && npm ci && npm run dev`. Los enlaces de cuenta solo se registran en el log de Development si no hay SMTP; no publicar esos logs.
- Producción: copiar `.env.example` a `.env`, definir secretos fuera de Git y configurar un origen HTTPS y SMTP con STARTTLS. Sin SMTP, registro y recuperación fallan con 503; con SMTP configurado, un fallo de entrega requiere revisar el proveedor y reenviar confirmación. No se ha probado un proveedor real. La confirmación/reset usa fragmentos de URL para no enviar tokens como query al servidor web.
- Adoptar un proxy TLS delante de Nginx, restringir host y acceso de red; usar un usuario de SQL de mínimo privilegio tras provisionar/migrar, certificados válidos y backups restaurables. La plantilla local sigue usando SA y TrustServerCertificate=True, no es una configuración productiva definitiva. El limitador es por instancia; detrás de proxy requiere configurar IPs de proxies de confianza y limitar también en el perímetro.
- El volumen de Data Protection persiste los tokens de Identity; protegerlo en reposo y restringir permisos. La configuración Compose no es un despliegue HA.
- JWT de acceso conserva su vida útil tras logout/reset (30 minutos por defecto); se revocan refresh tokens. El almacenamiento local del token se conserva por compatibilidad; migrar a cookies HttpOnly/SameSite + protección CSRF y política CSP probada antes de un lanzamiento de alta exposición. Web Locks no están disponibles en todos los navegadores.

## Comandos de aceptación

```bash
dotnet restore backend/Kognia.slnx
dotnet build backend/Kognia.slnx --configuration Release --no-restore
dotnet test backend/Kognia.slnx --configuration Release --no-build
cd frontend
npm ci
npm run lint
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
npm audit --audit-level=critical
cd ..
docker compose -f docker-compose.production.yml config --quiet
docker compose -f docker-compose.production.yml build
```

Los smoke tests de frontend interceptan las llamadas HTTP; no equivalen a un E2E conectado al backend. Ejecutar después registro, confirmación, login, inscripción, progreso, evaluación, certificado existente, checkout y administración con SQL/SMTP reales. No fusionar si CI falla o no existe evidencia de los jobs.

## Evidencia de esta revisión (27/12/2026)

| Verificación | Resultado local |
|---|---|
| `npm ci` (Node 24) | Correcto con lockfile actualizado |
| `npm test` | 7/7 aprobadas |
| `npm run lint` | 0 errores, 8 advertencias de hooks preexistentes (block2, block3, block4) |
| `npm run build` | Correcto (Vite 7.3.8) |
| `npm run test:e2e` | 4/4 aprobadas en Chromium alternativo instalado temporalmente; CDN oficial bloqueado con HTTP 403 en este entorno |
| `npm audit fix` (sin --force) | 0 vulnerabilidades detectadas tras actualizar dependencias compatibles (antes: 12, incluidas dos críticas) |
| Certificados y branding originales | 24 blobs de rutas congeladas comparados con SHA de main; sin cambios |
| `git diff --check` | Correcto |
| .NET restore/build/test | Bloqueado localmente: ejecutable dotnet ausente |
| Docker Compose config/build | Bloqueado localmente: Docker ausente; YAML de Compose parseado correctamente |
| GitHub Actions | Pendiente de ejecutar/revisar en el PR; no fusionar hasta validar |

No se ha desplegado ni configurado un proveedor real de correo/pagos. Las comprobaciones de seguridad son incrementales, no una certificación de seguridad.
