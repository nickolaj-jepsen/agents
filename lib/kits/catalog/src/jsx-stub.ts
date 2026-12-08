/** The JSX runtime a spec swaps in for React's: an element is its type, key and props, to walk. */
export const jsxDEV = (type: unknown, props: unknown, key?: unknown) => ({ type, key, props });
export const Fragment = "Fragment";
