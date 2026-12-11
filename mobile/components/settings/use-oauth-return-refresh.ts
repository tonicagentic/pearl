import { useEffect, useRef, type RefObject } from "react";
import { AppState, Platform } from "react-native";

/**
 * After the user leaves for an OAuth page, reload when the app returns to the
 * foreground. Set `waitingForReturn.current = true` right before opening the
 * authorization URL; it is cleared here once the reload fires.
 */
export function useOAuthReturnRefresh(
  waitingForReturn: RefObject<boolean>,
  reload: () => void | Promise<void>,
) {
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });

  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (state) => {
      if (
        state === "active" &&
        previous !== "active" &&
        waitingForReturn.current
      ) {
        waitingForReturn.current = false;
        void reloadRef.current();
      }
      previous = state;
    });
    return () => subscription.remove();
  }, [waitingForReturn]);
}
