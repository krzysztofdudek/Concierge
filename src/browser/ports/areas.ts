export type Areas = {
  /** The areas of work whose cards fit this folder best, none or several alike among them, and the cards that cannot be read. */
  fitting(folder: string): Promise<{ names: string[]; unread: string[] }>;
};
