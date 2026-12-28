import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/catalog/courses', route => route.fulfill({ json: [
    { id: '1', title: 'Curso publicado real', summary: 'Resumen', category: 'Tecnología', level: 'Beginner', lessons: 4 },
  ] }));
  await page.route('**/api/billing/plans', route => route.fulfill({ json: [
    { id: 'free', name: 'Free', description: 'Acceso básico', priceAmount: 0, currency: 'DOP', billingPeriod: 0, canCheckout: true },
    { id: 'premium', name: 'Premium', description: 'Acceso completo', priceAmount: 999, currency: 'DOP', billingPeriod: 0, canCheckout: false },
  ] }));
});

test('home reflects API catalog and does not invent ratings or payment availability', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Curso publicado real' })).toBeVisible();
  await expect(page.getByText('Pagos reales aún no disponibles.')).toBeVisible();
  await expect(page.getByText('500+')).toHaveCount(0);
  await expect(page.getByText('★ 4.8')).toHaveCount(0);
});

test('anonymous private route redirects to login', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
});

test('login updates navigation and logout clears the session', async ({ page }) => {
  await page.route('**/api/auth/login', route => route.fulfill({ json: {
    accessToken: 'access', refreshToken: 'refresh', accessTokenExpiresAtUtc: new Date(Date.now() + 3600000).toISOString(),
    userId: 'student', email: 'student@example.test', roles: ['Student'],
  } }));
  await page.route('**/api/auth/logout', route => route.fulfill({ status: 204 }));
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill('student@example.test');
  await page.getByLabel('Contraseña').fill('Kognia!2026');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('link', { name: 'Ir al dashboard' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
});

test('confirmation link submits the original token and removes it from the address', async ({ page }) => {
  await page.route('**/api/auth/confirm-email', async route => {
    expect(route.request().postDataJSON()).toEqual({ userId: 'user', token: 'abc+123=' });
    await route.fulfill({ json: { message: 'Email confirmed.' } });
  });
  await page.goto('/confirm-email#userId=user&token=abc%2B123%3D');
  await expect(page).toHaveURL(/\/confirm-email$/);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('Correo confirmado. Ya puedes iniciar sesión.')).toBeVisible();
});
