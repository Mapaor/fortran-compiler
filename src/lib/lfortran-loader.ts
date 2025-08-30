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
  onRuntimeInitialized?: () => void;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
  // Alternative methods that might be available
  ccall?: (name: string, returnType: string, argTypes: string[], args: any[]) => any;
  cwrap?: (name: string, returnType: string, argTypes: string[]) => (...args: any[]) => any;
  setValue?: (ptr: number, value: number, type: string) => void;
  getValue?: (ptr: number, type: string) => number;
  UTF8ToString?: (ptr: number) => string;
  stringToUTF8?: (str: string, ptr: number, maxBytesToRead: number) => void;
}

let moduleInstance: LFortranModule | null = null;

/**
 * Load the LFortran WASM module
 * @returns Promise that resolves to the loaded module
 */
export async function loadLFortranModule(): Promise<LFortranModule> {
  if (moduleInstance) {
    return moduleInstance;
  }

  return new Promise<LFortranModule>((resolve, reject) => {
    // Set up a timeout
    const timeout = setTimeout(() => {
      reject(new Error('LFortran module loading timed out after 30 seconds'));
    }, 30000);

    const cleanup = () => {
      clearTimeout(timeout);
    };

    // Check if module is already loaded
    if (window.Module && window.Module.FS) {
      moduleInstance = window.Module as LFortranModule;
      cleanup();
      resolve(moduleInstance);
      return;
    }

    // Set up module configuration before loading the script
    const moduleConfig = {
      print: (text: string) => {
        console.log('LFortran:', text);
      },
      printErr: (text: string) => {
        console.error('LFortran Error:', text);
      },
      locateFile: (path: string, scriptDirectory: string) => {
        // Handle missing .data files gracefully
        if (path.endsWith('.data')) {
          console.warn(`LFortran: ${path} not found, this is expected if no preloaded files are needed`);
          return path; // Return path as-is, let it fail gracefully
        }
        // For .wasm files, ensure they're loaded from the correct location
        if (path.endsWith('.wasm')) {
          return '/' + path;
        }
        return scriptDirectory + path;
      },
      onRuntimeInitialized: () => {
        moduleInstance = window.Module as LFortranModule;
        cleanup();
        resolve(moduleInstance);
      },
      onAbort: (what: string) => {
        cleanup();
        reject(new Error(`LFortran WASM module aborted: ${what}`));
      },
      // Suppress the automatic data file loading error
      noInitialRun: false,
      noExitRuntime: true
    };

    // Set the module configuration globally
    window.Module = moduleConfig;

    // Load the LFortran JavaScript file
    const script = document.createElement('script');
    script.src = '/lfortran.js';
    script.async = true;
    
    script.onload = () => {
      // Give some time for the module to initialize
      setTimeout(() => {
        if (window.Module && window.Module.FS && !moduleInstance) {
          moduleInstance = window.Module as LFortranModule;
          cleanup();
          resolve(moduleInstance);
        }
        // If still not ready after timeout, wait for onRuntimeInitialized
      }, 1000);
    };
    
    script.onerror = () => {
      cleanup();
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
  return moduleInstance !== null;
}

/**
 * Check if the module has FS support
 */
export function hasFileSystemSupport(): boolean {
  return moduleInstance !== null && moduleInstance.FS !== undefined;
}

/**
 * Write a file to the virtual filesystem (if supported)
 */
export function writeFile(path: string, content: string): void {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  if (!moduleInstance.FS) {
    throw new Error('File system not supported by this LFortran build');
  }
  
  // Create directories if needed
  const pathParts = path.split('/').slice(0, -1);
  if (pathParts.length > 0) {
    let currentPath = '';
    for (const part of pathParts) {
      if (part) {
        currentPath += '/' + part;
        try {
          moduleInstance.FS.mkdir(currentPath);
        } catch {
          // Directory might already exist
        }
      }
    }
  }
  
  moduleInstance.FS.writeFile(path, content);
}

/**
 * Read a file from the virtual filesystem (if supported)
 */
export function readFile(path: string): string {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  if (!moduleInstance.FS) {
    throw new Error('File system not supported by this LFortran build');
  }
  
  return moduleInstance.FS.readFile(path, { encoding: 'utf8' }) as string;
}

/**
 * List files in a directory (if supported)
 */
export function listFiles(path: string = '/'): string[] {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  if (!moduleInstance.FS) {
    return []; // Return empty array if FS not supported
  }
  
  return moduleInstance.FS.readdir(path).filter(name => name !== '.' && name !== '..');
}

/**
 * Delete a file from the virtual filesystem (if supported)
 */
export function deleteFile(path: string): void {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  if (!moduleInstance.FS) {
    return; // Silently return if FS not supported
  }
  
  try {
    moduleInstance.FS.unlink(path);
  } catch {
    // File might not exist
  }
}

/**
 * Check if a file exists (if supported)
 */
export function fileExists(path: string): boolean {
  if (!moduleInstance || !moduleInstance.FS) {
    return false;
  }
  
  try {
    return moduleInstance.FS.analyzePath(path).exists;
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
    throw new Error('callMain not supported by this LFortran build');
  }
  
  moduleInstance.callMain(args);
}

/**
 * Alternative execution method using ccall (if available)
 */
export function executeLFortranDirect(code: string): string {
  if (!moduleInstance) {
    throw new Error('LFortran module not loaded');
  }
  
  if (!moduleInstance.ccall) {
    throw new Error('ccall not supported by this LFortran build');
  }
  
  // This is a hypothetical direct execution method
  // The actual function name would depend on what LFortran exports
  try {
    return moduleInstance.ccall('lfortran_evaluate', 'string', ['string'], [code]);
  } catch (error) {
    throw new Error(`Failed to execute Fortran code: ${error}`);
  }
}