import { test, expect } from '@playwright/test';

test.describe('Painel Admin e Perfil (Controle de Acesso)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Entrar como Visitante")');
  });

  test('visitante não deve ter acesso ao painel admin na interface', async ({ page }) => {
    // Verifica se o link Painel Admin está ausente no menu
    await expect(page.locator('nav').getByText('Painel Admin')).not.toBeVisible();
  });

  test('visitante não deve ter acesso a Escalas, Membros, Repertório, Planejamento, Perfil ou Admin', async ({ page }) => {
    const nav = page.locator('nav');
    await expect(nav.getByText('Transpositor')).toBeVisible();
    await expect(nav.getByText('Levi Roboto')).toBeVisible();

    await expect(nav.getByText('Escalas')).not.toBeVisible();
    await expect(nav.getByText('Membros')).not.toBeVisible();
    await expect(nav.getByText('Repertório')).not.toBeVisible();
    await expect(nav.getByText('Planejamento')).not.toBeVisible();
    await expect(nav.getByText('Perfil')).not.toBeVisible();
    await expect(nav.getByText('Admin')).not.toBeVisible();
  });

  test('visitante ao clicar em Entrar deve voltar para a tela de login', async ({ page }) => {
    await page.locator('header button.top-btn-login').click();
    await expect(page.getByRole('button', { name: 'Entrar como Visitante' })).toBeVisible();
  });
});
