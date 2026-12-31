export interface NativeBridgeStatus {
  available: boolean;
  accessibilityEnabled: boolean;
  contactsGranted: boolean;
  callPhoneGranted: boolean;
  smsGranted: boolean;
  micGranted: boolean;
  cameraGranted: boolean;
  wakeWordEnabled: boolean;
}

interface RawRaniAndroidBridge {
  getStatusJson?: () => string;
  openAccessibilitySettings?: () => boolean;
  openNotificationListenerSettings?: () => boolean;
  openAppSettings?: () => boolean;
  setWakeWordEnabled?: (enabled: boolean) => boolean;
  openAppByName?: (appName: string) => boolean;
  readScreenText?: () => string;
  sendWhatsAppConfirmed?: (phone: string, message: string, userConfirmed: boolean) => boolean;
  clickWhatsAppSend?: (userConfirmed: boolean) => boolean;
  placeCallConfirmed?: (phone: string, userConfirmed: boolean) => boolean;
  sendSmsConfirmed?: (phone: string, message: string, userConfirmed: boolean) => boolean;
  getRecentNotificationsJson?: () => string;
}

function getRawBridge(): RawRaniAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { RaniAndroidBridge?: RawRaniAndroidBridge }).RaniAndroidBridge;
  return b && typeof b === 'object' ? b : null;
}

export function isAndroidBridgeAvailable(): boolean {
  return Boolean(getRawBridge());
}

export function getNativeBridgeStatus(): NativeBridgeStatus {
  const b = getRawBridge();
  if (!b?.getStatusJson) {
    return {
      available: false,
      accessibilityEnabled: false,
      contactsGranted: false,
      callPhoneGranted: false,
      smsGranted: false,
      micGranted: false,
      cameraGranted: false,
      wakeWordEnabled: false,
    };
  }
  try {
    const parsed = JSON.parse(b.getStatusJson()) as Partial<NativeBridgeStatus>;
    return {
      available: true,
      accessibilityEnabled: Boolean(parsed.accessibilityEnabled),
      contactsGranted: Boolean(parsed.contactsGranted),
      callPhoneGranted: Boolean(parsed.callPhoneGranted),
      smsGranted: Boolean(parsed.smsGranted),
      micGranted: Boolean(parsed.micGranted),
      cameraGranted: Boolean(parsed.cameraGranted),
      wakeWordEnabled: Boolean(parsed.wakeWordEnabled),
    };
  } catch {
    return {
      available: true,
      accessibilityEnabled: false,
      contactsGranted: false,
      callPhoneGranted: false,
      smsGranted: false,
      micGranted: false,
      cameraGranted: false,
      wakeWordEnabled: false,
    };
  }
}

export const nativeBridge = {
  openAccessibilitySettings: () => getRawBridge()?.openAccessibilitySettings?.() ?? false,
  openNotificationListenerSettings: () => getRawBridge()?.openNotificationListenerSettings?.() ?? false,
  openAppSettings: () => getRawBridge()?.openAppSettings?.() ?? false,
  setWakeWordEnabled: (enabled: boolean) => getRawBridge()?.setWakeWordEnabled?.(enabled) ?? false,
  openAppByName: (name: string) => getRawBridge()?.openAppByName?.(name) ?? false,
  readScreenText: () => getRawBridge()?.readScreenText?.() ?? '',
  sendWhatsAppConfirmed: (phone: string, message: string, confirmed: boolean) =>
    confirmed ? (getRawBridge()?.sendWhatsAppConfirmed?.(phone, message, true) ?? false) : false,
  clickWhatsAppSend: (confirmed: boolean) =>
    confirmed ? (getRawBridge()?.clickWhatsAppSend?.(true) ?? false) : false,
  placeCallConfirmed: (phone: string, confirmed: boolean) =>
    confirmed ? (getRawBridge()?.placeCallConfirmed?.(phone, true) ?? false) : false,
  sendSmsConfirmed: (phone: string, message: string, confirmed: boolean) =>
    confirmed ? (getRawBridge()?.sendSmsConfirmed?.(phone, message, true) ?? false) : false,
  getRecentNotifications: (): Array<{
    app: string;
    sender: string;
    title: string;
    body: string;
    important: boolean;
    timestamp: number;
  }> => {
    try {
      const raw = getRawBridge()?.getRecentNotificationsJson?.();
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },
};
