import { useEffect, type RefObject } from 'react';

const CAN_FOCUS = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** 弹窗打开时把焦点移进去，Tab 只在里面转，关掉后还给原来的按钮 */
export function useModalFocus(open: boolean, box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement as HTMLElement | null;
    const list = () => [...(box.current?.querySelectorAll<HTMLElement>(CAN_FOCUS) ?? [])].filter((x) => x.offsetParent !== null);
    if (!box.current?.contains(document.activeElement)) (list()[0] ?? box.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const l = list(), first = l[0], last = l[l.length - 1], at = document.activeElement;
      if (!first || !last) { e.preventDefault(); return; }
      if (!box.current?.contains(at)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); if (before?.isConnected) before.focus(); };
  }, [open, box]);
}
