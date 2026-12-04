import { test, expect } from '@playwright/test';
for (const width of [1280,390]) test(`brand and category control at ${width}px`, async ({page})=>{
  await page.setViewportSize({width,height:900}); await page.goto('/');
  const logos=page.locator('img.brand-logo'); await expect(logos).toHaveCount(2);
  for(const logo of await logos.all()) expect(await logo.evaluate((img: HTMLImageElement)=>img.complete&&img.naturalWidth>0)).toBe(true);
  const favicon=page.locator('link[rel=icon]'); const url=await favicon.getAttribute('href');
  const response=await page.request.get(url!); expect(response.ok()).toBe(true); expect(await response.text()).toContain('<svg');
  const select=page.getByLabel('Category',{exact:true}); await expect(select).toBeVisible();
  const geometry=await select.evaluate(el=>{const r=el.getBoundingClientRect(); const icon=el.parentElement!.querySelector('svg')!.getBoundingClientRect(); return {padding:parseFloat(getComputedStyle(el).paddingRight),delta:Math.abs(r.y+r.height/2-icon.y-icon.height/2),inset:r.right-icon.right,appearance:getComputedStyle(el).appearance};});
  expect(geometry.padding).toBeGreaterThanOrEqual(40);expect(geometry.delta).toBeLessThan(1);expect(geometry.inset).toBeGreaterThanOrEqual(12);expect(geometry.appearance).toBe('none');
  await select.selectOption('Sign & secure'); await expect(page.locator('.tool-card')).toHaveCount(4);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
