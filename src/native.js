// Phone features: back button, vibration, rest-timer notification, light/dark status bar.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';

export const isNative = Capacitor.isNativePlatform();
const REST_ID = 4201;
let notifAsked = false;

export const native = {
  isNative,
  onBack(fn) { if (isNative) App.addListener('backButton', fn); },
  onResume(fn) {
    if (isNative) App.addListener('appStateChange', s => { if (s.isActive) fn(); });
    else document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); });
  },
  exit() { if (isNative) App.minimizeApp().catch(() => App.exitApp()); },
  tap() { if (isNative) Haptics.impact({ style: ImpactStyle.Light }).catch(() => {}); },
  done() { if (isNative) Haptics.notification({ type: NotificationType.Success }).catch(() => {}); else if (navigator.vibrate) navigator.vibrate(200); },
  restEnded() {
    if (isNative) Haptics.vibrate({ duration: 600 }).catch(() => {});
    else if (navigator.vibrate) navigator.vibrate([300, 120, 300]);
  },
  async statusBar(dark) {
    if (!isNative) return;
    try { await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }); } catch {}
  },
  async scheduleRest(atMs, body) {
    if (!isNative) return;
    try {
      if (!notifAsked) {
        notifAsked = true;
        const p = await LocalNotifications.checkPermissions();
        if (p.display !== 'granted') await LocalNotifications.requestPermissions();
      }
      await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] });
      await LocalNotifications.schedule({ notifications: [{
        id: REST_ID, title: 'Rest is over', body: body || 'Time for your next set 💪',
        schedule: { at: new Date(atMs), allowWhileIdle: true }, foreground: true
      }] });
    } catch (e) { console.warn('rest notification', e); }
  },
  async cancelRest() {
    if (!isNative) return;
    try { await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] }); } catch {}
  }
};
