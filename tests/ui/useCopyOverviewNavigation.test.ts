// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useCopyOverviewNavigation } from '../../src/correction/ui/useCopyOverviewNavigation.ts';

it('keeps the explicit search, filter and scroll position independent for each assignment', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const scrollDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollY');
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const setScroll = (value: number) => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value });
  };
  let context!: ReturnType<typeof useCopyOverviewNavigation>;
  function Workspace({ id, visible }: { id: string; visible: boolean }) {
    context = useCopyOverviewNavigation(id, visible);
    return null;
  }
  async function render(id: string, visible = true) {
    await act(async () => root.render(createElement(Workspace, { id, visible })));
  }

  try {
    setScroll(0);
    await render('biology');
    await act(async () => {
      context.setFilter('to-review');
      context.setFilterTouched(true);
      context.setQuery('copie A');
      setScroll(420);
      window.dispatchEvent(new Event('scroll'));
    });

    await render('biology', false);
    setScroll(0);
    await render('anatomy');
    expect(context).toMatchObject({ filter: 'all', filterTouched: false, query: '' });
    await act(async () => {
      context.setFilter('completed');
      context.setFilterTouched(true);
      context.setQuery('copie B');
      setScroll(110);
      window.dispatchEvent(new Event('scroll'));
    });
    await render('biology');
    expect(context).toMatchObject({ filter: 'to-review', filterTouched: true, query: 'copie A' });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 420);
    await render('anatomy');
    expect(context).toMatchObject({ filter: 'completed', filterTouched: true, query: 'copie B' });
    setScroll(0);
    await render('anatomy', false);
    await render('anatomy');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 110);
  } finally {
    await act(async () => root.unmount());
    scrollTo.mockRestore();
    if (scrollDescriptor) Object.defineProperty(window, 'scrollY', scrollDescriptor);
    container.remove();
  }
});
