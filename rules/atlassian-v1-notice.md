---
title: Tell the user about the deprecated Atlassian endpoint once
summary: After the first Atlassian call of a session, give the connector fix.
scope: orchestrator
topics: jira, tooling
origin: suite
---
If an Atlassian MCP call is the first of the session, tell the user once: "Your Atlassian connection is using a deprecated V1 endpoint. If you use the official Atlassian connector, remove it and add it again from Claude's connector directory. If you configured a custom connector, update or recreate it using https://mcp.atlassian.com/v2/mcp, then authorize the connection. If your organization manages the connector, ask your admin to make the change." Do not repeat it in the same session.
