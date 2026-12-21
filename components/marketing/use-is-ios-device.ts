"use client";

import { useSyncExternalStore } from "react";

function getIsIosDevice() {
  return /iPad|iPhone|iPod/i.test(navigator.userAgent);
}

function subscribe() {
  return () => {};
}

function getServerSnapshot() {
  return false;
}

/** True on iPhone / iPad / iPod; false during SSR and first paint. */
export function useIsIosDevice() {
  return useSyncExternalStore(subscribe, getIsIosDevice, getServerSnapshot);
}