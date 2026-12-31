import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/conversation.css";
import "./styles/composer.css";
import "./styles/approval.css";
import "./styles/pages.css";
import "./styles/plugins.css";
import "./styles/redact.css";
import "./styles/buddy.css";
import "./styles/branches.css";
import "./styles/extras.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { connect } from "./bridge";

const root = document.getElementById("root");
if (root) void connect().then((bridge) => createRoot(root).render(<StrictMode><App bridge={bridge} /></StrictMode>));
