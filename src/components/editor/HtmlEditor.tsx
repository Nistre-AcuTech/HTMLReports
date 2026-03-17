import { useState, useRef, useCallback, useEffect } from "react";
import { injectEditingScript } from "@/lib/iframe-editing-script";
import { Upload, Download, FileCode2 } from "lucide-react";

export default function HtmlEditor() {
  const [originalHtml, setOriginalHtml] = useState<string | null>(null);
  const [currentHtml, setCurrentHtml] = useState<string | null>(null);
  const [editableSrcdoc, setEditableSrcdoc] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [hasChanges, setHasChanges] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // File loading
  const handleLoadFile = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".html,.htm";
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      setFileName(file.name);
      const text = await file.text();
      setOriginalHtml(text);
      setCurrentHtml(text);
      setEditableSrcdoc(injectEditingScript(text));
      setHasChanges(false);
      setActiveTag(null);
    };
    input.click();
  }, []);

  // Listen for messages from iframe
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const msg = event.data;
      if (!msg || !msg.type) return;

      switch (msg.type) {
        case "html-snapshot":
          setCurrentHtml(msg.html);
          setHasChanges(true);
          break;
        case "element-selected":
          setActiveTag(msg.tag || null);
          break;
        case "element-blur":
          setActiveTag(null);
          break;
      }
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [originalHtml]);

  // Export modified HTML
  const handleExport = useCallback(() => {
    // Request latest snapshot
    iframeRef.current?.contentWindow?.postMessage({ type: "get-html" }, "*");
    setTimeout(() => {
      const html = currentHtml || originalHtml;
      if (!html) return;
      const blob = new Blob([html], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName || "edited-report.html";
      a.click();
      URL.revokeObjectURL(url);
    }, 200);
  }, [currentHtml, originalHtml, fileName]);

  return (
    <div className="h-screen flex flex-col bg-gray-50">
      {/* Toolbar */}
      <header className="bg-white border-b px-4 py-2 flex items-center gap-3 shrink-0 z-20">
        <FileCode2 size={20} className="text-purple-600" />
        <h1 className="text-sm font-semibold text-gray-800 truncate">
          {fileName ? fileName : "HTML Report Editor"}
        </h1>

        {activeTag && (
          <span className="text-[10px] bg-gray-200 text-gray-600 px-2 py-0.5 rounded font-mono">
            &lt;{activeTag}&gt;
          </span>
        )}

        {hasChanges && (
          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">
            Unsaved changes
          </span>
        )}

        <div className="flex-1" />

        <div className="flex items-center gap-1">
          <button
            onClick={handleLoadFile}
            title={editableSrcdoc ? "Load a different HTML file to edit" : "Open an HTML file to edit in-place"}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-100 border border-gray-200"
          >
            <Upload size={14} /> {editableSrcdoc ? "Load Different File" : "Open HTML File"}
          </button>
          {editableSrcdoc && (
            <button
              onClick={handleExport}
              title="Download the edited HTML file with all changes applied"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-purple-600 hover:bg-purple-700"
            >
              <Download size={14} /> Export HTML
            </button>
          )}
        </div>
      </header>

      {/* Main area */}
      {!editableSrcdoc ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <div className="w-20 h-20 rounded-full bg-purple-50 flex items-center justify-center mx-auto mb-6">
              <FileCode2 size={36} className="text-purple-400" />
            </div>
            <h2 className="text-xl font-semibold text-gray-700 mb-2">
              Open an HTML file to edit
            </h2>
            <p className="text-sm text-gray-400 mb-6 max-w-md mx-auto">
              Load any HTML report and edit its content directly. All original
              styling and formatting will be preserved exactly as-is.
            </p>
            <button
              onClick={handleLoadFile}
              className="px-6 py-2.5 bg-purple-600 text-white rounded-lg text-sm font-medium hover:bg-purple-700 transition-colors"
            >
              Choose HTML File
            </button>
            <p className="text-xs text-gray-300 mt-4">
              Click any text to edit it. Use the floating toolbar for formatting.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-hidden">
          <iframe
            ref={iframeRef}
            srcDoc={editableSrcdoc}
            className="w-full h-full border-0"
            title="HTML Editor"
            sandbox="allow-same-origin allow-scripts"
          />
        </div>
      )}
    </div>
  );
}
