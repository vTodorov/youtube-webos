/**
 * Playback speed (features/playback-speed) against the built bundle on both
 * flavours. The webOS 22+ build, on a page that has WebCodecs (stubbed, with
 * MediaSource and Web Audio): nothing is installed while the setting is off
 * (MediaSource and URL untouched, YouTube's speed flag not offered), the panel
 * has the row, turning it on installs the engine's hook and the menu flag, a
 * shortcut with the setting off says where to turn it on. The panel's speed
 * selector stays disabled until the feature is on and reloads the current
 * video at its position independently of YouTube's own menu. Without WebCodecs
 * (webOS 22), and in the legacy build, which has no engine at all: no row,
 * and the shortcut says webOS 23 is needed.
 *
 * Run: node tests/behaviour/playback-speed-test.cjs [bundle] [legacy|modern]
 */
const { createPage, flavour } = require('../harness/page.cjs');
const { createReport } = require('../harness/report.cjs');
const {
  wait,
  waitFor,
  KEYS,
  DIGIT,
  press,
  toasts,
  panelCheckbox,
  cycleRow,
  showPanel
} = require('../harness/fixtures.cjs');

const report = createReport();
const t = report.check;
const modern = flavour === 'modern';

/** A watch page; with `codecs`, the WebCodecs, Web Audio and MSE stubs the engine looks for. */
function boot(config, codecs) {
  const stubs = { loads: [] };
  const page = createPage({
    page: 'watch',
    ua: codecs ? 'webos25' : undefined,
    config: Object.assign({ shortcut_key_1: 'speed_up' }, config),
    setup(win) {
      if (!codecs) return;
      win.AudioDecoder = class {};
      win.EncodedAudioChunk = class {};
      win.AudioContext = class {};
      win.MediaSource = class {
        addSourceBuffer() {}
      };
      stubs.addSourceBuffer = win.MediaSource.prototype.addSourceBuffer;
      stubs.createObjectURL = win.URL.createObjectURL;
      const player = win.document.createElement('div');
      player.id = 'ytlr-player__player-container-player';
      player.getVideoData = () => ({ video_id: 'dQw4w9WgXcQ' });
      player.getCurrentTime = () => 42;
      player.getPlayerState = () => 1;
      player.loadVideoById = (id, at) => stubs.loads.push([id, at]);
      win.document.getElementById('ytlr-player__player-container').appendChild(player);
    }
  });
  return Object.assign(page, { stubs });
}

/** The 'enableSpeedOptions' flag as YouTube reads it off a fresh config object. */
const speedFlag = (win) => win.eval('({}).enableSpeedOptions');

(async () => {
  if (modern) {
    // ---- off (the default): nothing installed -----------------------------------------
    {
      const page = boot({}, true);
      const { win, stubs } = page;
      await wait(50);
      t(
        'off: MediaSource and URL are untouched',
        win.MediaSource.prototype.addSourceBuffer === stubs.addSourceBuffer &&
          win.URL.createObjectURL === stubs.createObjectURL
      );
      t(
        'off: YouTube is not offered its speed menu',
        speedFlag(win) === undefined,
        String(speedFlag(win))
      );
      press(win, DIGIT(1));
      await waitFor(() => toasts(win).some((x) => /Turn on Playback Speed/.test(x)), 1000);
      t(
        'off: the shortcut says where to turn it on',
        toasts(win).some((x) => /Turn on Playback Speed/.test(x)),
        toasts(win).join(' | ')
      );

      // ---- turned on in the panel: installed ---------------------------------------
      await showPanel(page);
      Array.from(win.document.querySelectorAll('.ytaf-tab-btn'))
        .find((tab) => tab.textContent === 'UI Tweaks')
        .click();
      const box = panelCheckbox(win, 'Playback Speed (experimental)');
      const speedRow = cycleRow(win, 'Playback Speed', '#ytaf-page-ui-tweaks');
      const selectedSpeed = () => speedRow?.querySelector('.ytaf-value').textContent;
      t(
        'the UI Tweaks page has the row',
        !!box && !!box.closest('#ytaf-page-ui-tweaks') && !box.checked
      );
      speedRow?.click();
      t(
        'off: the speed selector is disabled and stays at 1x on click',
        speedRow?.classList.contains('ytaf-unavailable') && selectedSpeed() === '1x'
      );
      box.click();
      t(
        'on: the engine hooks MediaSource and URL',
        win.MediaSource.prototype.addSourceBuffer !== stubs.addSourceBuffer &&
          win.URL.createObjectURL !== stubs.createObjectURL
      );
      t('on: YouTube is offered its speed menu', speedFlag(win) === true, String(speedFlag(win)));
      t(
        'on: the controller is there for diagnostics',
        !!win.ytafSpeed && win.ytafSpeed.getSpeed() === 1
      );
      if (speedRow) {
        speedRow.focus();
        press(win, KEYS.RIGHT);
      }
      t(
        'on: the right arrow selects 1.25x from the settings panel',
        selectedSpeed() === '1.25x' && win.ytafSpeed.getSpeed() === 1.25
      );
      if (speedRow) await waitFor(() => stubs.loads.length > 0, 2000);
      t(
        'the panel speed change reloads the current video at the current position',
        stubs.loads.length === 1 && stubs.loads[0][0] === 'dQw4w9WgXcQ' && stubs.loads[0][1] === 42
      );
      box.click();
      t(
        'off again: the menu flag stands aside',
        speedFlag(win) === undefined,
        String(speedFlag(win))
      );
    }
    // ---- on from the start ----------------------------------------------------------
    {
      const { win, stubs } = boot({ enablePlaybackSpeed: true }, true);
      await wait(50);
      t(
        'on at start: installed before YouTube creates a MediaSource',
        win.MediaSource.prototype.addSourceBuffer !== stubs.addSourceBuffer
      );
      const transportControlsRenderer = {
        right: [
          {
            type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED_BUTTON',
            button: {
              buttonRenderer: { isDisabled: true, command: { showToastAction: {} } }
            }
          }
        ]
      };
      const response = win.JSON.parse(
        // Model the other fields in a /next response so it passes the parse size gate.
        JSON.stringify({ transportControls: { transportControlsRenderer } }).padEnd(600)
      );
      const button =
        response.transportControls.transportControlsRenderer.right[0].button.buttonRenderer;
      t(
        'a disabled Speed button opens the overlay even if it arrived with an unavailable command',
        button.isDisabled === false &&
          button.command.openClientOverlayAction?.type ===
            'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED' &&
          !button.command.showToastAction
      );
    }
  }

  // ---- no WebCodecs (webOS 22), or the legacy build: no row, the shortcut says why ------
  {
    const page = boot({ enablePlaybackSpeed: true }, false);
    const { win } = page;
    await wait(50);
    await showPanel(page);
    t(
      'without WebCodecs: no Playback Speed row',
      panelCheckbox(win, 'Playback Speed (experimental)') === null
    );
    press(win, KEYS.BACK);
    await wait(50);
    press(win, DIGIT(1));
    await waitFor(() => toasts(win).length > 0, 1000);
    t(
      modern
        ? 'webOS 22: the shortcut says webOS 23 is needed'
        : 'legacy build: the shortcut says webOS 23 is needed',
      toasts(win).some((x) => x === 'Playback speed needs webOS 23 or newer'),
      toasts(win).join(' | ')
    );
  }

  report.finish();
})();
