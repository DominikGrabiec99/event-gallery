// API przeglądarek, których nie ma w lib.dom.
interface Window {
  /** File System Access (Chrome/Edge na komputerze). */
  showSaveFilePicker?(options?: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }): Promise<FileSystemFileHandle>;
}

interface Navigator {
  userAgentData?: { mobile: boolean };
}
