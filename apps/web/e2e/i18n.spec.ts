import { expect, test } from '@playwright/test';

// Collapses every kind of whitespace (including the narrow no-break space used by `fr`) to one space.
const normalize = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

test('renders French left-to-right by default', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.headers()['x-content-type-options']).toBe('nosniff');

  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'fr');
  await expect(html).toHaveAttribute('dir', 'ltr');

  // The title is "Hessabi" in both languages, so the subtitle identifies the locale.
  await expect(page.getByRole('heading', { level: 1, name: 'Hessabi' })).toBeVisible();
  await expect(page.getByText('Fondation — étape 1')).toBeVisible();

  const amount = page.getByTestId('sample-amount');
  await expect(amount).toBeVisible();
  expect(normalize(await amount.textContent())).toBe('1 250 DH');
});

test('switches to Arabic right-to-left with Latin digits only', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'العربية' }).click();

  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(html).toHaveAttribute('dir', 'rtl');

  await expect(page.getByRole('heading', { level: 1, name: 'Hessabi' })).toBeVisible();
  await expect(page.getByText('الأساس — المرحلة الأولى')).toBeVisible();

  const amount = page.getByTestId('sample-amount');
  await expect(amount).toBeVisible();
  const text = normalize(await amount.textContent());
  expect(text).toBe('1 250 درهم');
  // Latin digits are present, and no other decimal digit (Arabic-Indic, Persian…) remains.
  expect(text).toMatch(/[0-9]/);
  expect(text.replace(/[0-9]/g, '')).not.toMatch(/\p{Nd}/u);
});
