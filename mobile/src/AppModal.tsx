import React from 'react';
import { Modal, type ModalProps } from 'react-native';
import { StatusBar } from 'expo-status-bar';

// A full-screen Modal has its own native window on Android, so the root
// StatusBar does not reach it and the system falls back to light icons.
// Every full-screen page in this app sits on a light background in both
// colour schemes, so re-apply dark icons inside the modal window. Layout,
// safe areas and children are left exactly as each screen already had them.
// Translucent sheets keep using Modal directly: they float over a page whose
// status bar is already correct.
export function AppModal({ children, ...props }: ModalProps) {
  return <Modal {...props}>
    <StatusBar style="dark" />
    {children}
  </Modal>;
}
