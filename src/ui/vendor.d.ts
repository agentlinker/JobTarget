declare module '*.css';
declare module 'frappe-gantt-style';
declare module 'frappe-gantt' {
  export default class Gantt {
    constructor(element: HTMLElement, tasks: Array<Record<string, unknown>>, options?: Record<string, unknown>);
    clear(): void;
  }
}
