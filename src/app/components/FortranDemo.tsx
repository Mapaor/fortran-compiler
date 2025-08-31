"use client";

import React, { useState, useCallback } from "react";
import {
  loadLFortranModule,
  isModuleReady,
  writeFile,
  readFile,
  listFiles,
  deleteFile,
  fileExists,
  executeLFortran
} from "@/lib/lfortran-loader";

/**
 * LFortran WASM Playground
 * A React component that provides an online Fortran compiler using LFortran WebAssembly
 */

export default function FortranDemo() {
  const [moduleReady, setModuleReady] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("Click 'Load LFortran' to start");
  const [source, setSource] = useState(
`program hello_world
  implicit none
  integer :: i
  
  ! Create a data file
  open(unit=10, file="output.dat", status="replace")
  
  do i = 1, 10
     write(10, *) "Line", i, "- Hello from Fortran!"
  end do
  
  close(10)
  
  print *, "Program completed successfully!"
end program hello_world`
  );
  
  const [output, setOutput] = useState("");
  const [fsFiles, setFsFiles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [consoleOutput, setConsoleOutput] = useState("");

  const refreshFileList = useCallback(() => {
    try {
      const files = listFiles('/');
      setFsFiles(files);
    } catch (err) {
      console.error('Failed to list files:', err);
    }
  }, []);

  const loadModule = useCallback(async () => {
    setLoadingMsg("Loading LFortran WASM module...");
    setError(null);
    
    try {
      await loadLFortranModule();
      setModuleReady(true);
      setLoadingMsg("LFortran loaded successfully!");
      refreshFileList();
    } catch (err) {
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

      // Capture console output
      let capturedOutput = "";
      const originalConsoleLog = console.log;
      const originalConsoleError = console.error;
      
      console.log = (...args) => {
        const message = args.join(' ');
        if (!message.includes('LFortran:')) { // Don't capture our own debug messages
          capturedOutput += message + '\n';
        }
        originalConsoleLog(...args);
      };
      
      console.error = (...args) => {
        const message = args.join(' ');
        if (!message.includes('LFortran Error:')) { // Don't capture our own debug messages
          capturedOutput += 'ERROR: ' + message + '\n';
        }
        originalConsoleError(...args);
      };

      try {
        // Try different LFortran execution methods
        // The exact method depends on how LFortran WASM was built
        
        console.log('Attempting to execute LFortran...');
        
        try {
          // Method 1: Try to run directly with --run flag
          console.log('Trying method 1: --run flag');
          executeLFortran(['--run', '/program.f90']);
        } catch (e1) {
          console.log('Method 1 failed:', e1);
          
          try {
            // Method 2: Try compile then execute
            console.log('Trying method 2: compile + execute');
            executeLFortran(['/program.f90', '-o', '/program']);
            if (fileExists('/program')) {
              executeLFortran(['/program']);
            } else {
              console.log('Compiled program not found in filesystem');
            }
          } catch (e2) {
            console.log('Method 2 failed:', e2);
            
            try {
              // Method 3: Try direct execution (some builds interpret directly)
              console.log('Trying method 3: direct execution');
              executeLFortran(['/program.f90']);
            } catch (e3) {
              console.log('Method 3 failed:', e3);
              
              // Method 4: Try with -e flag
              try {
                console.log('Trying method 4: -e flag');
                executeLFortran(['-e', '/program.f90']);
              } catch {
                console.log('All execution methods failed');
                throw new Error('Unable to execute Fortran program. LFortran may not support the expected command-line interface.');
              }
            }
          }
        }
        
        // Small delay to allow any file operations to complete
        await new Promise(resolve => setTimeout(resolve, 200));
        
        // Try to read output file if it exists
        let outputContent = "";
        if (fileExists('/output.dat')) {
          outputContent = readFile('/output.dat');
        } else {
          // Check for other common output files
          const files = listFiles('/');
          const outputFiles = files.filter(f => 
            f.endsWith('.dat') || 
            f.endsWith('.out') || 
            f.endsWith('.txt') ||
            f === 'output'
          );
          
          if (outputFiles.length > 0) {
            outputContent = readFile('/' + outputFiles[0]);
          }
        }
        
        setOutput(outputContent || "No output file generated");
        setConsoleOutput(capturedOutput || "Program executed (no console output)");
        
      } finally {
        console.log = originalConsoleLog;
        console.error = originalConsoleError;
      }

      refreshFileList();
      
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setConsoleOutput("Execution failed: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsRunning(false);
    }
  }, [source, refreshFileList]);

  const downloadFile = useCallback((filename: string) => {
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

                <label className="px-4 py-2 bg-gray-600 text-white rounded-lg cursor-pointer hover:bg-gray-700 transition-colors">
                  Upload File
                  <input
                    type="file"
                    accept=".f90,.f,.for,.fortran"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                <button
                  onClick={refreshFileList}
                  className="px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-colors"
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
                </h3>
                <div className="bg-gray-50 border border-gray-300 rounded-lg p-4 h-48 overflow-auto">
                  {fsFiles.length === 0 ? (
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
              <li>Write your Fortran code in the editor (or upload a .f90 file)</li>
              <li>Click &quot;Compile &amp; Run&quot; to execute your program</li>
              <li>View the output in the console or check generated files</li>
              <li>Download any generated files using the filesystem panel</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
