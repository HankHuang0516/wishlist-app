import React from 'react';
import { Linking, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { validatedScamCaseUrl } from './scamCase';

/** Red 「疑似詐騙」 warning shown wherever a blacklisted item surfaces; tapping it
 *  opens the public scam record. Renders nothing without a valid case URL.
 *  Keep it outside any card-wide Pressable so the tap cannot open the product. */
export function ScamLabel({ url, detail = false, style }: { url?: string | null; detail?: boolean; style?: StyleProp<ViewStyle> }) {
  let href: string | null = null;
  try { href = validatedScamCaseUrl(url); } catch { href = null; }
  if (!href) return null;
  return <Pressable accessibilityRole="link" accessibilityLabel="疑似詐騙警示，查看疑似詐騙紀錄" hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
    onPress={() => void Linking.openURL(href).catch(() => {})} style={[s.pressable, style]}>
    <Text numberOfLines={1} style={[s.text, detail && s.detailText]}>{detail ? '疑似詐騙（點看疑似詐騙紀錄）' : '疑似詐騙'}</Text>
  </Pressable>;
}
const s = StyleSheet.create({
  pressable: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  text: { color: '#c40000', fontWeight: '800', fontSize: 15 },
  detailText: { fontSize: 18 },
});
