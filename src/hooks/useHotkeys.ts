import { useEffect } from "react";
import type { DependencyList } from "react";

interface Hotkey {
  combo: string;
  handler: (event: KeyboardEvent) => void;
  preventDefault?: boolean;
}

function normalize(combo: string) {
  const parts = combo
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);

  const modifiers = {
    ctrl: false,
    shift: false,
    alt: false,
    meta: false,
  };

  let key: string | null = null;

  for (const part of parts) {
    switch (part) {
      case "ctrl":
      case "control":
        modifiers.ctrl = true;
        break;
      case "shift":
        modifiers.shift = true;
        break;
      case "alt":
      case "option":
        modifiers.alt = true;
        break;
      case "meta":
      case "cmd":
      case "command":
        modifiers.meta = true;
        break;
      default:
        key = part;
    }
  }

  return { modifiers, key };
}

function matches(event: KeyboardEvent, combo: ReturnType<typeof normalize>) {
  if (combo.modifiers.ctrl !== event.ctrlKey) return false;
  if (combo.modifiers.shift !== event.shiftKey) return false;
  if (combo.modifiers.alt !== event.altKey) return false;
  if (combo.modifiers.meta !== event.metaKey) return false;

  if (!combo.key) {
    return true;
  }

  const eventKey = event.key.toLowerCase();
  if (combo.key === "space") {
    return eventKey === " " || eventKey === "spacebar" || eventKey === "space";
  }
  return combo.key === eventKey;
}

export function useHotkeys(hotkeys: Hotkey[], deps: DependencyList = []) {
  useEffect(() => {
    const compiled = hotkeys.map((hotkey) => ({
      ...hotkey,
      combo: normalize(hotkey.combo),
    }));

    const handler = (event: KeyboardEvent) => {
      for (const hotkey of compiled) {
        if (matches(event, hotkey.combo)) {
          if (hotkey.preventDefault) {
            event.preventDefault();
          }
          hotkey.handler(event);
          break;
        }
      }
    };

    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
