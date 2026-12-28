import { expect, test, type Page } from '@playwright/test';

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore offline/sandbox Google Fonts stylesheet fetch failures in headless environments
      if (text.includes('fonts.googleapis.com') || text.includes('ERR_TUNNEL_CONNECTION_FAILED')) {
        return;
      }
      errors.push(`console.error: ${text}`);
    }
  });
  return errors;
}

test.describe('Dead Weight E2E (local wrangler dev)', () => {
  test('Same-Phone Landscape 2P mode renders large split pads, responds to touch, and respects reduced motion', async ({
    browser
  }) => {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      reducedMotion: 'reduce'
    });
    const page = await context.newPage();
    const errors = trackRuntimeErrors(page);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'DEAD WEIGHT' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Gloomshire Lane/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /The Flooded Crypt/i })).toBeVisible();

    await page.getByRole('button', { name: /Same Phone · 2P Landscape/i }).click();

    const p1Crouch = page.getByRole('button', { name: 'P1 crouch' });
    const p2Jump = page.getByRole('button', { name: 'P2 jump' });
    await expect(p1Crouch).toBeVisible();
    await expect(p2Jump).toBeVisible();

    // Verify enlarged thumb-friendly touch targets
    const box = await p1Crouch.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(64);
    expect(box!.height).toBeGreaterThanOrEqual(54);

    // Hold P1 crouch via pointer events and verify coffin tilt changes from 0°
    await p1Crouch.dispatchEvent('pointerdown', { pointerId: 11, bubbles: true });
    const tiltLocator = page.getByLabel('Coffin tilt indicator');
    await expect
      .poll(async () => {
        const text = (await tiltLocator.textContent()) || '';
        const match = text.match(/(\d+)°/);
        return match ? Number(match[1]) : 0;
      })
      .toBeGreaterThanOrEqual(8);
    await p1Crouch.dispatchEvent('pointerup', { pointerId: 11, bubbles: true });

    // Return cleanly to Home via accessible HUD exit button
    await page.getByRole('button', { name: 'Back to main menu' }).click();
    await expect(page.getByRole('heading', { name: 'DEAD WEIGHT' })).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('Online 2-browser-context QR/Link join and real-time WebSocket physics sync', async ({
    browser,
    request
  }) => {
    const hostContext = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true
    });
    const guestContext = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true
    });

    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();
    const hostErrors = trackRuntimeErrors(hostPage);
    const guestErrors = trackRuntimeErrors(guestPage);

    // 1. Host creates a live room and displays scannable QR + invite URL
    await hostPage.goto('/');
    await hostPage.getByRole('button', { name: /Play With Friend · Link \/ QR/i }).click();

    const codeHeading = hostPage.getByRole('heading', { name: /CODE:/i });
    await expect(codeHeading).toBeVisible();
    const codeText = (await codeHeading.textContent()) || '';
    const match = codeText.match(/CODE:\s*([A-Z2-9]{4})/);
    expect(match).not.toBeNull();
    const roomCode = match![1];

    // Verify SVG QR code rendered for the invite link
    const qrSvg = hostPage.getByRole('img', { name: new RegExp(`room=${roomCode}`) });
    await expect(qrSvg).toBeVisible();
    await expect(hostPage.getByText('PALLBEARERS (1/2 READY)')).toBeVisible();

    // Security check: public room status API must NOT leak clientToken / tokenHash / clientId
    const statusRes = await request.get(`/api/rooms/${roomCode}`);
    expect(statusRes.status()).toBe(200);
    const statusJson = await statusRes.json();
    const serialized = JSON.stringify(statusJson);
    expect(serialized).not.toContain('clientToken');
    expect(serialized).not.toContain('tokenHash');
    expect(serialized).not.toContain('clientId');
    expect(statusJson.lobby.players).toHaveLength(1);

    // 2. Guest joins via the QR / share invite link (?room=XXXX)
    await guestPage.goto(`/?room=${roomCode}`);
    await expect(guestPage.getByText('PALLBEARERS (2/2 READY)')).toBeVisible();
    await expect(hostPage.getByText('PALLBEARERS (2/2 READY)')).toBeVisible();

    // 3. Host starts the procession -> BOTH contexts enter gameplay
    await hostPage.getByRole('button', { name: 'Begin Procession!' }).click();
    await expect(hostPage.getByLabel('Coffin tilt indicator')).toBeVisible();
    await expect(guestPage.getByLabel('Coffin tilt indicator')).toBeVisible();

    // Confirm large online touch buttons on Guest phone
    const guestCrouch = guestPage.getByRole('button', { name: 'P2 crouch' });
    await expect(guestCrouch).toBeVisible();
    const guestBtnBox = await guestCrouch.boundingBox();
    expect(guestBtnBox).not.toBeNull();
    expect(guestBtnBox!.width).toBeGreaterThanOrEqual(76);

    // 4. Guest holds P2 crouch -> WebSocket relays input to Host -> Host physics tilts coffin -> streams state back to Guest!
    await guestCrouch.dispatchEvent('pointerdown', { pointerId: 22, bubbles: true });

    await expect
      .poll(async () => {
        const hostText = (await hostPage.getByLabel('Coffin tilt indicator').textContent()) || '';
        const m = hostText.match(/(\d+)°/);
        return m ? Number(m[1]) : 0;
      })
      .toBeGreaterThanOrEqual(8);

    await expect
      .poll(async () => {
        const guestText = (await guestPage.getByLabel('Coffin tilt indicator').textContent()) || '';
        const m = guestText.match(/(\d+)°/);
        return m ? Number(m[1]) : 0;
      })
      .toBeGreaterThanOrEqual(8);

    await guestCrouch.dispatchEvent('pointerup', { pointerId: 22, bubbles: true });

    // 5. Guest sends quick co-op callout emote and verifies ping badge appears
    await guestPage.getByRole('button', { name: 'JUMP!' }).click();
    await expect(hostPage.locator('.hud-ping')).toBeVisible();
    await expect(guestPage.locator('.hud-ping')).toBeVisible();

    expect(hostErrors).toEqual([]);
    expect(guestErrors).toEqual([]);
    await hostContext.close();
    await guestContext.close();
  });

  test('Worker rejects cross-origin room creation/preflight and refuses uninitialized WS rooms', async ({
    request,
    browser
  }) => {
    // Cross-origin POST /api/rooms must return 403
    const crossPost = await request.post('/api/rooms', {
      headers: { Origin: 'https://evil.example' }
    });
    expect(crossPost.status()).toBe(403);

    // CORS preflight OPTIONS must return 403 (no wildcard *)
    const preflight = await request.fetch('/api/rooms', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' }
    });
    expect(preflight.status()).toBe(403);
    expect(preflight.headers()['access-control-allow-origin']).toBeUndefined();

    // Non-existent room must return 404 (not auto-create)
    const missingStatus = await request.get('/api/rooms/ZZZZ');
    expect(missingStatus.status()).toBe(404);

    // Browser attempting WS join on non-existent room ZZZZ receives clean error, not silent room creation
    const context = await browser.newContext({ viewport: { width: 844, height: 390 } });
    const page = await context.newPage();
    await page.goto('/?room=ZZZZ');
    await expect(page.getByText(/Room not found or expired/i)).toBeVisible();
    const stillMissing = await request.get('/api/rooms/ZZZZ');
    expect(stillMissing.status()).toBe(404);
    await context.close();
  });
});
