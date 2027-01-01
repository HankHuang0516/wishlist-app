import React from 'react';
import { Modal, type ModalProps } from 'react-native';
import { StatusBar, setStatusBarStyle } from 'expo-status-bar';

// A full-screen Modal has its own native window on Android, so the root
// StatusBar does not reach it and the system falls back to light icons.
// Every full-screen page in this app sits on a light background in both
// colour schemes, so re-apply dark icons inside the modal window. Layout,
// safe areas and children are left exactly as each screen already had them.
// The translucent wish sheet keeps using Modal directly, with the same
// dark re-apply inside its own window (NativeProductWishes).
export function AppModal({ children, onShow, ...props }: ModalProps) {
  // The dark style set at mount can reach Android before the modal window
  // is registered (dialog.show()), so it never lands and the system keeps
  // light icons. Re-apply it once the window is shown; the caller's own
  // onShow still runs. iOS already shows dark icons, so this is a no-op
  // there.
  const handleShow: ModalProps['onShow'] = event => {
    setStatusBarStyle('dark');
    requestAnimationFrame(() => setStatusBarStyle('dark'));
    onShow?.(event);
  };
  return <Modal {...props} onShow={handleShow}>
    <StatusBar style="dark" />
    {children}
  </Modal>;
}
