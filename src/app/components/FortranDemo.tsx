"use client";

import React, { useState, useCallback } from "react";
import {
  loadLFortranModule,
  isModuleReady,
  hasFileSystemSupport,
  writeFile,
  readFile,
  listFiles,
  deleteFile,
  fileExists,
  executeLFortran,
  executeLFortranDirect
} from "@/lib/lfortran-loader";

/**
 * LFortran WASM Playground
 * A React component that provides an online Fortran compiler using LFortran WebAssembly
 */

export default function FortranDemo() {
  const [moduleReady, setModuleReady] = useState(false);
  const [hasFS, setHasFS] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("Click 'Load LFortran' to start");
  const [source, setSource] = useState(
`program hello_world
  implicit none
  integer :: i
  
  print *, "Hello from LFortran!"
  print *, "Computing factorial of 5:"
  
  i = 5
  print *, i, "! =", factorial(i)
  
contains
  
  function factorial(n) result(result)
    implicit none
    integer, intent(in) :: n
    integer :: result
    integer :: i
    
    result = 1
    do i = 1, n
      result = result * i
    end do
  end function factorial
  
end program hello_world`
  );
  
  const [output, setOutput] = useState("");
  const [fsFiles, setFsFiles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [consoleOutput, setConsoleOutput] = useState("");

  const refreshFileList = useCallback(() => {
    if (!hasFileSystemSupport()) {
      setFsFiles([]);
      return;
    }
    
    try {
      const files = listFiles('/');
      setFsFiles(files);
    } catch (err) {
      console.error('Failed to list files:', err);
      setFsFiles([]);
    }
  }, []);

  const loadModule = useCallback(async () => {
    setLoadingMsg("Loading LFortran WASM module...");
    setError(null);
    
    try {
      console.log("Starting LFortran module load...");
      await loadLFortranModule();
      
      // Check if the module is ready
      if (isModuleReady()) {
        setModuleReady(true);
        
        // Check if FS is supported
        const fsSupported = hasFileSystemSupport();
        setHasFS(fsSupported);
        
        if (fsSupported) {
          setLoadingMsg("LFortran loaded with file system support!");
          refreshFileList();
        } else {
          setLoadingMsg("LFortran loaded (no file system - direct execution mode)");
        }
        
        console.log("LFortran module loaded and ready!");
        
        // Log available module functions for debugging
        const wasmModule = window.Module;
        console.log("Available module functions:", Object.keys(wasmModule || {}));
        console.log("FS available:", !!wasmModule?.FS);
        console.log("callMain available:", !!wasmModule?.callMain);
        console.log("ccall available:", !!wasmModule?.ccall);
      } else {
        throw new Error("Module loaded but not ready");
      }
    } catch (err) {
      console.error("Failed to load LFortran:", err);
      setError(err instanceof Error ? err.message : String(err));
      setLoadingMsg("Failed to load LFortran");
    }
  }, [refreshFileList]);

  const runCode = useCallback(async () => {
    if (!isModuleReady()) {
      setError("LFortran module not ready");
      return;
    }

    setIsRunning(true);
    setError(null);
    setOutput("");
    setConsoleOutput("");

    try {
      console.log("Starting code execution...");
      
      // Capture console output
      let capturedOutput = "";
      const originalConsoleLog = console.log;
      const originalConsoleError = console.error;
      
      console.log = (...args) => {
        const message = args.join(' ');
        if (!message.includes('LFortran:') && !message.includes('Available module')) {
          capturedOutput += message + '\n';
        }
        originalConsoleLog(...args);
      };
      
      console.error = (...args) => {
        const message = args.join(' ');
        if (!message.includes('LFortran Error:')) {
          capturedOutput += 'ERROR: ' + message + '\n';
        }
        originalConsoleError(...args);
      };

      try {
        if (hasFileSystemSupport()) {
          // File system mode - write to files and execute
          console.log("Using file system mode");
          
          // Clean up old files
          try {
            deleteFile('/program.f90');
            deleteFile('/program');
            deleteFile('/output.dat');
          } catch {
            // Files might not exist
          }

          // Write the source code
          writeFile('/program.f90', source);

          // Try to compile and run the program
          try {
            executeLFortran(['--run', '/program.f90']);
          } catch {
            try {
              executeLFortran(['/program.f90', '-o', '/program']);
              if (fileExists('/program')) {
                executeLFortran(['/program']);
              }
            } catch {
              executeLFortran(['/program.f90']);
            }
          }
          
          // Try to read output file if it exists
          let outputContent = "";
          if (fileExists('/output.dat')) {
            outputContent = readFile('/output.dat');
          }
          
          setOutput(outputContent || "No output file generated");
          
        } else {
          // Direct execution mode - try alternative approaches
          console.log("Using direct execution mode (no FS)");
          
          // Try different execution methods
          try {
            // Method 1: Try direct evaluation if available
            if (window.Module?.ccall) {
              console.log("Attempting ccall execution");
              const result = executeLFortranDirect(source);
              setOutput(result);
            } else {
              // Method 2: Try callMain with code as argument
              console.log("Attempting callMain execution");
              executeLFortran(['-c', source]);
              setOutput("Code executed (output in console)");
            }
          } catch (directError) {
            console.warn("Direct execution failed, trying alternative:", directError);
            // Method 3: Try simple evaluation
            try {
              executeLFortran(['--eval', source]);
              setOutput("Code evaluated (output in console)");
            } catch {
              throw new Error("No supported execution method available");
            }
          }
        }
        
        setConsoleOutput(capturedOutput || "Program executed successfully");
        
      } finally {
        console.log = originalConsoleLog;
        console.error = originalConsoleError;
      }

      // Refresh file list if FS is available
      if (hasFileSystemSupport()) {
        refreshFileList();
      }
      
    } catch (err) {
      console.error("Execution error:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
    }
  }, [source, refreshFileList]);

  const downloadFile = useCallback((filename: string) => {
    if (!hasFileSystemSupport()) {
      setError("File system not supported - cannot download files");
      return;
    }
    
    try {
      const content = readFile('/' + filename);
      const blob = new Blob([content], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const viewFile = useCallback((filename: string) => {
    if (!hasFileSystemSupport()) {
      setError("File system not supported - cannot view files");
      return;
    }
    
    try {
      const content = readFile('/' + filename);
      setOutput(content);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    if (!hasFileSystemSupport()) {
      setError("File system not supported - cannot upload files");
      e.target.value = '';
      return;
    }
    
    const file = files[0];
    try {
      const content = await file.text();
      writeFile('/' + file.name, content);
      refreshFileList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    
    // Reset the input
    e.target.value = '';
  }, [refreshFileList]);

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-7xl mx-auto">
        <div className="bg-white rounded-lg shadow-lg p-6">
          <h1 className="text-3xl font-bold text-gray-900 mb-6">
            Online Fortran Compiler
          </h1>
          <p className="text-gray-600 mb-6">
            Compile and run Fortran code in your browser using LFortran WebAssembly
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Editor Section */}
            <div className="lg:col-span-2">
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Fortran Source Code
                </label>
                <textarea
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className="w-full h-96 p-4 font-mono text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-gray-50"
                  placeholder="Enter your Fortran code here..."
                />
              </div>

              {/* Control Buttons */}
              <div className="flex flex-wrap gap-3 mb-4">
                <button
                  onClick={loadModule}
                  disabled={moduleReady}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:bg-gray-400 hover:bg-blue-700 transition-colors"
                >
                  {moduleReady ? 'LFortran Loaded' : 'Load LFortran'}
                </button>

                <button
                  onClick={runCode}
                  disabled={!moduleReady || isRunning}
                  className="px-4 py-2 bg-green-600 text-white rounded-lg disabled:bg-gray-400 hover:bg-green-700 transition-colors"
                >
                  {isRunning ? 'Running...' : 'Compile & Run'}
                </button>

                <label className="px-4 py-2 bg-gray-600 text-white rounded-lg cursor-pointer hover:bg-gray-700 transition-colors disabled:bg-gray-400">
                  Upload File
                  <input
                    type="file"
                    accept=".f90,.f,.for,.fortran"
                    onChange={handleFileUpload}
                    className="hidden"
                    disabled={!hasFileSystemSupport()}
                  />
                </label>

                <button
                  onClick={refreshFileList}
                  disabled={!hasFileSystemSupport()}
                  className="px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-colors disabled:bg-gray-400"
                >
                  Refresh Files
                </button>
              </div>

              {/* Status */}
              <div className="text-sm text-gray-600">
                <strong>Status:</strong> {loadingMsg}
                {error && <span className="text-red-600 ml-2">Error: {error}</span>}
              </div>
            </div>

            {/* Output & Files Section */}
            <div className="space-y-6">
              {/* Virtual Filesystem */}
              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-3">
                  Virtual Filesystem
                  {!hasFileSystemSupport() && (
                    <span className="text-sm font-normal text-orange-600 ml-2">
                      (Not supported by this build)
                    </span>
                  )}
                </h3>
                <div className="bg-gray-50 border border-gray-300 rounded-lg p-4 h-48 overflow-auto">
                  {!hasFileSystemSupport() ? (
                    <p className="text-gray-500 text-sm">
                      File system not available in this LFortran build.
                      Code output will appear in the console section below.
                    </p>
                  ) : fsFiles.length === 0 ? (
                    <p className="text-gray-500 text-sm">No files in filesystem</p>
                  ) : (
                    <div className="space-y-2">
                      {fsFiles.map((file) => (
                        <div key={file} className="flex items-center justify-between">
                          <span className="font-mono text-sm text-gray-700">{file}</span>
                          <div className="flex gap-2">
                            <button
                              onClick={() => viewFile(file)}
                              className="text-xs px-2 py-1 bg-blue-100 text-blue-700 rounded hover:bg-blue-200"
                            >
                              View
                            </button>
                            <button
                              onClick={() => downloadFile(file)}
                              className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded hover:bg-green-200"
                            >
                              Download
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Console Output */}
              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-3">
                  Console Output
                </h3>
                <textarea
                  readOnly
                  value={consoleOutput}
                  className="w-full h-32 p-3 font-mono text-sm bg-black text-green-400 border border-gray-300 rounded-lg resize-none"
                  placeholder="Console output will appear here..."
                />
              </div>

              {/* File Output */}
              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-3">
                  File Output
                </h3>
                <textarea
                  readOnly
                  value={output}
                  className="w-full h-48 p-3 font-mono text-sm bg-gray-50 border border-gray-300 rounded-lg resize-none"
                  placeholder="File contents will appear here..."
                />
              </div>
            </div>
          </div>

          {/* Help Section */}
          <div className="mt-8 p-4 bg-blue-50 rounded-lg border border-blue-200">
            <h3 className="text-lg font-semibold text-blue-900 mb-2">How to use:</h3>
            <ol className="list-decimal list-inside text-sm text-blue-800 space-y-1">
              <li>Click &quot;Load LFortran&quot; to initialize the WebAssembly module</li>
              <li>Write your Fortran code in the editor</li>
              <li>Click &quot;Compile &amp; Run&quot; to execute your program</li>
              <li>View the output in the console section</li>
              {hasFileSystemSupport() && (
                <li>Upload .f90 files and download generated files using the filesystem panel</li>
              )}
            </ol>
            {!hasFileSystemSupport() && moduleReady && (
              <div className="mt-3 p-3 bg-orange-50 border border-orange-200 rounded">
                <p className="text-sm text-orange-800">
                  <strong>Note:</strong> This LFortran build doesn&apos;t support file operations. 
                  Your code will be executed directly and output will appear in the console.
                  File I/O operations in your Fortran code may not work as expected.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
