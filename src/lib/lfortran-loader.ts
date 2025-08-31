/**
 * LFortran WASM Loader
 * Utility functions to load and initialize the LFortran WebAssembly module
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

declare global {
  interface Window {
    Module: any;
    LFortranModule?: () => Promise<any>;
  }
}

export interface LFortranModule {
  FS?: {
    writeFile: (path: string, data: string | Uint8Array) => void;
    readFile: (path: string, options?: { encoding?: string }) => string | Uint8Array;
    readdir: (path: string) => string[];
    mkdir: (path: string) => void;
    unlink: (path: string) => void;
    analyzePath: (path: string) => { exists: boolean };
  };
  callMain?: (args: string[]) => void;
  ccall?: (funcName: string, returnType: string, argTypes: string[], args: any[]) => any;
  cwrap?: (funcName: string, returnType: string, argTypes: string[]) => (...args: any[]) => any;
  onRuntimeInitialized?: () => void;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
  // Add any other properties that might be available
  [key: string]: any;
}

// Simple in-memory filesystem for when FS is not available
class SimpleFS {
  private files: Map<string, string> = new Map();

  writeFile(path: string, content: string): void {
    this.files.set(path, content);
  }

  readFile(path: string): string {
    const content = this.files.get(path);
    if (content === undefined) {
      throw new Error(`File not found: ${path}`);
    }
    return content;
  }

  readdir(path: string): string[] {
    if (path !== '/') return [];
    return Array.from(this.files.keys()).map(p => p.startsWith('/') ? p.slice(1) : p);
  }

  unlink(path: string): void {
    this.files.delete(path);
  }

  analyzePath(path: string): { exists: boolean } {
    return { exists: this.files.has(path) };
  }

  mkdir(): void {
    // No-op for simple implementation
  }
}

let moduleInstance: LFortranModule | null = null;
let fallbackFS: SimpleFS | null = null;

/**
 * Get the filesystem interface (either real FS or fallback)
 */
function getFS() {
  if (moduleInstance?.FS) {
    return moduleInstance.FS;
  }
  if (!fallbackFS) {
    fallbackFS = new SimpleFS();
  }
  return fallbackFS;
}

/**
 * Load the LFortran WASM module
 * @returns Promise that resolves to the loaded module
 */
export async function loadLFortranModule(): Promise<LFortranModule> {
  if (moduleInstance) {
    return moduleInstance;
  }

  return new Promise<LFortranModule>((resolve, reject) => {
    // Check if module is already loaded
    if (window.Module && window.Module.FS) {
      moduleInstance = window.Module as LFortranModule;
      resolve(moduleInstance);
      return;
    }

    // Set up module configuration before loading the script
    const moduleConfig = {
      // Console output handlers
      print: (text: string) => {
        console.log('LFortran:', text);
      },
      printErr: (text: string) => {
        console.error('LFortran Error:', text);
      },
      // Runtime initialization callback
      onRuntimeInitialized: () => {
        console.log('LFortran runtime initialized');
        console.log('Available module properties:', Object.keys(window.Module));
        moduleInstance = window.Module as LFortranModule;
        resolve(moduleInstance);
      },
      // Error handler
      onAbort: (what: any) => {
        console.error('LFortran aborted:', what);
        // Don't reject here, let's see what we can work with
        console.log('Available module properties after abort:', Object.keys(window.Module));
        moduleInstance = window.Module as LFortranModule;
        resolve(moduleInstance);
      }
    };

    // Set the module configuration globally
    window.Module = moduleConfig;

    // Load the LFortran JavaScript file
    const script = document.createElement('script');
    script.src = '/lfortran.js';
    script.async = true;
    
    script.onload = () => {
      // If onRuntimeInitialized wasn't called, the module might be ready immediately
      if (window.Module && window.Module.FS && !moduleInstance) {
        moduleInstance = window.Module as LFortranModule;
        resolve(moduleInstance);
      }
      // Otherwise, wait for onRuntimeInitialized callback
    };
    
    script.onerror = () => {
      reject(new Error('Failed to load LFortran WASM module'));
    };

    document.head.appendChild(script);
  });
}

/**
 * Get the current module instance (if loaded)
 */
export function getModuleInstance(): LFortranModule | null {
  return moduleInstance;
}

/**
 * Check if the module is loaded and ready
 */
export function isModuleReady(): boolean {
  return moduleInstance !== null && (moduleInstance.FS !== undefined || moduleInstance.callMain !== undefined);
}

/**
 * Write a file to the virtual filesystem
 */
export function writeFile(path: string, content: string): void {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  const fs = getFS();
  
  // Create directories if needed
  const pathParts = path.split('/').slice(0, -1);
  if (pathParts.length > 0) {
    let currentPath = '';
    for (const part of pathParts) {
      if (part) {
        currentPath += '/' + part;
        try {
          fs.mkdir(currentPath);
        } catch {
          // Directory might already exist
        }
      }
    }
  }
  
  fs.writeFile(path, content);
}

/**
 * Read a file from the virtual filesystem
 */
export function readFile(path: string): string {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  const fs = getFS();
  
  if (moduleInstance.FS) {
    return fs.readFile(path, { encoding: 'utf8' }) as string;
  } else {
    return (fs as SimpleFS).readFile(path);
  }
}

/**
 * List files in a directory
 */
export function listFiles(path: string = '/'): string[] {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  const fs = getFS();
  return fs.readdir(path).filter(name => name !== '.' && name !== '..');
}

/**
 * Delete a file from the virtual filesystem
 */
export function deleteFile(path: string): void {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  const fs = getFS();
  
  try {
    fs.unlink(path);
  } catch {
    // File might not exist
  }
}

/**
 * Check if a file exists
 */
export function fileExists(path: string): boolean {
  if (!moduleInstance) {
    return false;
  }
  
  const fs = getFS();
  
  try {
    return fs.analyzePath(path).exists;
  } catch {
    return false;
  }
}

/**
 * Execute LFortran with given arguments
 */
export function executeLFortran(args: string[]): void {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  if (!moduleInstance.callMain) {
    throw new Error('LFortran callMain function not available');
  }
  
  moduleInstance.callMain(args);
}