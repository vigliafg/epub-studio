declare module 'epubjs' {
  export interface Location {
    start: { cfi: string; href: string; displayed: { page: number; total: number } };
    end: { cfi: string; href: string };
  }

  export interface NavItem {
    id: string;
    href: string;
    label: string;
    subitems?: NavItem[];
  }

  export interface Rendition {
    display(target?: string): Promise<void>;
    next(): Promise<void>;
    prev(): Promise<void>;
    destroy(): void;
    currentLocation(): Location | null;
    resize(width?: number, height?: number): void;
    on(event: string, cb: (...args: any[]) => void): void;
    off(event: string, cb: (...args: any[]) => void): void;
    themes: {
      register(name: string, rules: Record<string, Record<string, string>>): void;
      select(name: string): void;
      fontSize(size: string): void;
      override(name: string, value: string, important?: boolean): void;
    };
    annotations: {
      highlight(
        cfi: string,
        data: Record<string, unknown>,
        cb?: (...args: any[]) => void,
        className?: string,
        styles?: Record<string, string>,
      ): void;
      remove(cfi: string, type: string): void;
    };
    hooks: { content: { register(cb: (contents: any) => void): void } };
  }

  export interface Book {
    ready: Promise<void>;
    loaded: { navigation: Promise<{ toc: NavItem[] }>; metadata: Promise<any> };
    renderTo(element: HTMLElement | string, options?: Record<string, unknown>): Rendition;
    destroy(): void;
    spine: { items: { href: string; index: number }[] };
    locations: { generate(chars?: number): Promise<unknown>; length(): number };
    coverUrl(): Promise<string | null>;
  }

  export default function ePub(input: ArrayBuffer | string | Blob, options?: Record<string, unknown>): Book;
}
