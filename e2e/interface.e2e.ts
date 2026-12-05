import { test, expect } from '@playwright/test';
for (const colorScheme of ['light','dark'] as const) {
  for (const width of [390,768,1280]) {
    test(`${colorScheme} interface at ${width}px`, async ({page}) => {
      await page.emulateMedia({colorScheme, reducedMotion:'reduce'});
      await page.setViewportSize({width,height:900});
      await page.goto('/');
      expect(await page.locator('body').evaluate(el=>getComputedStyle(el).color)).toBe(colorScheme==='dark'?'rgb(237, 242, 248)':'rgb(28, 39, 54)');
      expect(await page.locator('.hero').evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link',{name:'Skip to tools'})).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#tools')).toBeFocused();
      await page.getByRole('button',{name:'Rotate pages',exact:false}).click();
      await expect(page.locator('#upload-panel')).toBeFocused();
      await expect(page.locator('#upload-panel h3')).toHaveText('Rotate pages');
      await page.getByRole('link',{name:'Change tool'}).click();
      await expect(page.locator('#tools')).toBeFocused();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      if(width===390){
        const toggle=page.getByRole('button',{name:'Toggle navigation'});
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded','true');
        await page.getByRole('link',{name:'How it works',exact:true}).focus();
        await page.keyboard.press('Escape');
        await expect(toggle).toHaveAttribute('aria-expanded','false');
        await expect(toggle).toBeFocused();
      }
    });
  }
}
test('theme responds to system changes without reload',async({page})=>{
  await page.emulateMedia({colorScheme:'light'});await page.goto('/');
  const initial=await page.locator('.hero').evaluate(el=>getComputedStyle(el).backgroundColor);
  await page.emulateMedia({colorScheme:'dark'});
  expect(await page.locator('.hero').evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe(initial);
  await page.emulateMedia({colorScheme:'light'});
  expect(await page.locator('.hero').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(initial);
});
