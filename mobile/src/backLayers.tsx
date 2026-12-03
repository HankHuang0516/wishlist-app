import React, { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

// 返回是回到上一步 (Hank 2026-12-03). The whole App has ONE Android hardware-back listener. A screen whose inner step is not a
// Modal (the explore map, an opened wish list, a sub-page drawn in place) adds a layer while that step shows; back closes the
// newest layer of the tab on screen first, then the App's own fallback runs (the previous tab), and only then Android leaves
// the App. Modals take back themselves through onRequestClose, which must also go back one step, not close everything.
type Layer = { scope: string; run: () => void };
type Layers = { add: (layer: Layer) => () => void };
const LayersContext = createContext<Layers | null>(null);
const ScopeContext = createContext('app');

/** The newest layer that belongs to the tab on screen (or to the whole App), or undefined. */
export function topLayer<T extends { scope: string }>(layers: readonly T[], scope: string) {
  for (let i = layers.length - 1; i >= 0; i--) if (layers[i].scope === scope || layers[i].scope === 'app') return layers[i];
  return undefined;
}

export function BackLayers({ scope, fallback, children }: { scope: string; fallback: () => boolean; children: ReactNode }) {
  const layers = useRef<Layer[]>([]), current = useRef({ scope, fallback });
  current.current = { scope, fallback };
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const top = topLayer(layers.current, current.current.scope);
      if (top) { top.run(); return true; }
      return current.current.fallback();
    });
    return () => subscription.remove();
  }, []);
  const value = useMemo<Layers>(() => ({ add: layer => { layers.current = [...layers.current, layer]; return () => { layers.current = layers.current.filter(l => l !== layer); }; } }), []);
  return <LayersContext.Provider value={value}>{children}</LayersContext.Provider>;
}

/** Layers added inside belong to this tab: they only take back while it is the tab on screen. */
export function BackScope({ name, children }: { name: string; children: ReactNode }) {
  return <ScopeContext.Provider value={name}>{children}</ScopeContext.Provider>;
}

/** While `active`, Android back runs `back` (one step back) instead of anything older. No-op outside BackLayers. */
export function useBackLayer(active: boolean, back: () => void) {
  const layers = useContext(LayersContext), scope = useContext(ScopeContext), latest = useRef(back);
  latest.current = back;
  useEffect(() => {
    if (!active || !layers) return;
    return layers.add({ scope, run: () => latest.current() });
  }, [active, layers, scope]);
}
