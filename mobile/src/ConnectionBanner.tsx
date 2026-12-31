import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { iosColors, iosRadius, iosSpacing, iosType } from './iosTheme';
import { READ_COPY } from './readRetry';

/** Only the connection-trouble words float; every other error stays where 2.0.29
 *  put it, shown in full. Returns the words to float, or '' for anything else. */
export function connectionNoticeText(text: string): string {
  return ([READ_COPY.reconnecting[0], READ_COPY.kept[0], READ_COPY.fresh[0]] as string[]).includes(text) ? text : '';
}

/** The one connection notice for 探索, the home tab, 我的商品 and a seller shop.
 *  It floats at the very bottom of its screen — above the tab bar on tabbed
 *  pages, a safe distance from the bottom edge on pages without one — taking
 *  no layout space, so the normal screen is exactly as before and nothing
 *  moves when it appears or goes away. No text, nothing rendered at all.
 *  pointerEvents none: it never blocks a button. Screen readers still hear
 *  it through the live region. The parent must be the screen's root view. */
export function ConnectionBanner({ text, alert = true }: { text: string; alert?: boolean }) {
  if (!text) return null;
  return <View pointerEvents="none" style={s.float}>
    <Text accessibilityRole={alert ? "alert" : undefined} accessibilityLiveRegion="polite" numberOfLines={2} style={s.pill}>{text}</Text>
  </View>;
}

const s = StyleSheet.create({
  float: { position: 'absolute', left: iosSpacing.lg, right: iosSpacing.lg, bottom: 16, zIndex: 10, elevation: 10,
    alignItems: 'center' },
  pill: { ...iosType.footnote, color: iosColors.white, backgroundColor: 'rgba(41,37,36,0.94)',
    paddingHorizontal: iosSpacing.md, paddingVertical: iosSpacing.xs, borderRadius: iosRadius.pill,
    overflow: 'hidden', textAlign: 'center' },
});
