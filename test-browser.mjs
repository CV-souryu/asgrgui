import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  console.log('Navigating to http://localhost:5173...');
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });
  
  // Get page info
  const title = await page.title();
  console.log('Page title:', title);
  
  // Check if app element exists
  const appExists = await page.locator('#app').count();
  console.log('App element count:', appExists);
  
  // Check tabs
  const tabs = await page.locator('.tab').count();
  console.log('Tabs found:', tabs);
  
  // Take screenshot
  await page.screenshot({ path: 'screenshot-initial.png', fullPage: true });
  console.log('Screenshot saved: screenshot-initial.png');
  
  // Check for console errors
  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  
  // Click on "配置" tab
  const configTab = page.locator('.tab[data-tab="config"]');
  if (await configTab.count() > 0) {
    console.log('Clicking 配置 tab...');
    await configTab.click();
    await page.waitForTimeout(500);
    
    // Take screenshot of config panel
    await page.screenshot({ path: 'screenshot-config.png', fullPage: true });
    console.log('Screenshot saved: screenshot-config.png');
    
    // Check for blocks
    const blocks = await page.locator('[data-block]').count();
    console.log('Blocks found:', blocks);
    
    // Check for "进入关卡" block
    const enterStageBlock = page.locator('[data-block="enter-stage"]');
    if (await enterStageBlock.count() > 0) {
      console.log('进入关卡 block found');
      
      // Drag the block to config list (simulate creating an enter-stage node)
      const configDropzone = page.locator('[data-config-dropzone]');
      const dropList = page.locator('[data-config-list]');
      
      if (await dropList.count() > 0) {
        console.log('Dragging 进入关卡 to flow canvas...');
        
        // Simulate drag and drop
        await enterStageBlock.hover();
        await page.mouse.down();
        await dropList.hover();
        await page.mouse.up();
        await page.waitForTimeout(500);
        
        await page.screenshot({ path: 'screenshot-after-drag.png', fullPage: true });
        console.log('Screenshot saved: screenshot-after-drag.png');
      }
    }
  }
  
  // Wait a bit and check for console errors
  await page.waitForTimeout(1000);
  
  if (consoleErrors.length > 0) {
    console.log('\nConsole errors found:');
    consoleErrors.forEach(err => console.log('  -', err));
  } else {
    console.log('\nNo console errors');
  }
  
  await browser.close();
  console.log('\nTest completed');
}

main().catch(e => {
  console.error('Error:', e.message);
  process.exit(1);
});
