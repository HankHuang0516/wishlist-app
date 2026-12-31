import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { iosColors, iosRadius, iosSpacing, iosType } from './iosTheme';

/** The one connection notice for 我的商品, the home tab and a seller shop
 * . Its slot is always there at the same height, so the
 *  notice appearing or going away never moves the products below it, never
 *  covers a success message, and (pointerEvents none) never blocks a button.
 *  Screen readers still hear it through the live region. */
export const CONNECTION_SLOT_HEIGHT = 48;

export function ConnectionBanner({ text, alert = true }: { text: string; alert?: boolean }) {
  return <View pointerEvents="none" style={s.slot}>
    {!!text && <Text accessibilityRole={alert ? "alert" : undefined} accessibilityLiveRegion="polite" numberOfLines={2} style={s.pill}>{text}</Text>}
  </View>;
}

const s = StyleSheet.create({
  slot: { height: CONNECTION_SLOT_HEIGHT, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: iosSpacing.lg },
  pill: { ...iosType.footnote, color: iosColors.white, backgroundColor: 'rgba(41,37,36,0.94)',
    paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.xs, borderRadius: iosRadius.pill,
    overflow: 'hidden', textAlign: 'center' },
});
