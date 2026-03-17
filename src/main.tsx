import React from "react";
import ReactDOM from "react-dom/client";
import HtmlEditor from "./components/editor/HtmlEditor";
import "./globals.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HtmlEditor />
  </React.StrictMode>
);
