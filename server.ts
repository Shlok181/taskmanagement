import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Memory store for email dispatches
  interface EmailLog {
    id: string;
    recipient: string;
    taskTitle: string;
    dueDate: string;
    priority: string;
    reminderOption: string;
    dispatchedAt: string;
    subject: string;
    htmlBody: string;
  }

  const emailLogs: EmailLog[] = [];

  // API route to get sent email simulation logs
  app.get("/api/email-logs", (req, res) => {
    res.json({ logs: emailLogs.slice().reverse() });
  });

  // API route to initiate a simulated task reminder dispatch
  app.post("/api/simulate-email", (req, res) => {
    try {
      const { recipient, taskTitle, description, dueDate, priority, reminderOption } = req.body;

      if (!recipient || !taskTitle) {
        return res.status(400).json({ error: "miserably formed params: recipient and taskTitle are required." });
      }

      const id = "outbox_" + Math.random().toString(36).substr(2, 9);
      const dispatchedAt = new Date().toISOString();
      const subject = `⏰ [Reminder Alert] Task Deadline: "${taskTitle}"`;
      
      const htmlBody = `
        <div style="font-family: system-ui, -apple-system, sans-serif; background-color: #f8fafc; padding: 24px; color: #1e293b;">
          <div style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
            <div style="background-color: #4f46e5; padding: 24px; text-align: center;">
              <span style="font-size: 32px;">⏰</span>
              <h2 style="color: #ffffff; margin: 8px 0 0 0; font-size: 20px; font-weight: 700;">Workspace Deadline Alert</h2>
              <p style="color: #c7d2fe; margin: 4px 0 0 0; font-size: 12px; font-weight: 500; text-transform: uppercase; letter-spacing: 0.1em;">Simulated Delivery Platform</p>
            </div>
            
            <div style="padding: 24px; line-height: 1.6;">
              <p style="margin: 0 0 16px 0; font-size: 14px;">Hello standard user,</p>
              <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569;">
                This simulated message was triggered based on your active deadline reminder option: <strong style="color: #4f46e5;">"${reminderOption}"</strong>.
              </p>
              
              <div style="background-color: #f1f5f9; border-radius: 12px; padding: 16px; border: 1px solid #cbd5e1; margin-bottom: 24px;">
                <h3 style="margin: 0 0 8px 0; font-size: 15px; color: #0f172a; font-weight: 700;">${taskTitle}</h3>
                ${description ? `<p style="margin: 0 0 12px 0; font-size: 13px; color: #475569;">${description}</p>` : ""}
                
                <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                  <tr>
                    <td style="padding: 4px 0; color: #64748b; font-weight: 600;">Due Deadline:</td>
                    <td style="padding: 4px 0; text-align: right; color: #1e293b; font-weight: 700;">${dueDate}</td>
                  </tr>
                  <tr>
                    <td style="padding: 4px 0; color: #64748b; font-weight: 600;">Priority Degree:</td>
                    <td style="padding: 4px 0; text-align: right; color: #e11d48; font-weight: 750; text-transform: uppercase;">${priority}</td>
                  </tr>
                </table>
              </div>
              
              <div style="text-align: center; margin-bottom: 8px;">
                <a href="#" style="background-color: #4f46e5; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 8px; font-size: 13px; font-weight: 600; display: inline-block;">View Task in Workspace</a>
              </div>
            </div>
            
            <div style="background-color: #f8fafc; padding: 16px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 11px; color: #94a3b8;">
              This alert is routed from Sandbox Container ingress. Sent to ${recipient}
            </div>
          </div>
        </div>
      `;

      const newLog: EmailLog = {
        id,
        recipient,
        taskTitle,
        dueDate,
        priority,
        reminderOption,
        dispatchedAt,
        subject,
        htmlBody,
      };

      emailLogs.push(newLog);

      // Keep record pile optimized
      if (emailLogs.length > 50) {
        emailLogs.shift();
      }

      return res.json({ success: true, log: newLog });
    } catch (e: any) {
      return res.status(500).json({ error: e.message || "Email log parsing failure." });
    }
  });

  // Initialize safe server-side Google Gen AI client with appropriate SDK properties
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Safe server-side API proxy route for Gemini suggestions
  app.post("/api/suggest-tasks", async (req, res) => {
    try {
      const { currentTasks, goalPrompt } = req.body;

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: "GEMINI_API_KEY environment variable is not defined on the server.",
        });
      }

      // Structure current lists into compact summaries so they fit with minimal prompt cost
      const tasksSummary = Array.isArray(currentTasks)
        ? currentTasks
            .slice(0, 15) // Limit context size for rapid speed
            .map((t) => `- [${t.priority || "medium"}] ${t.title || "Untitled"}: ${t.description || ""} (Tags: ${Array.isArray(t.tags) ? t.tags.join(", ") : ""})`)
            .join("\n")
        : "No current tasks in the list.";

      const prompt = `
Generate 3 to 5 recommended actionable tasks for my workspace.

${goalPrompt ? `My specific target goal or project focus is: "${goalPrompt}"` : "Please look at my current list of tasks to suggest logical next steps or complementary targets."}

Here are my currently existing tasks for context and structure patterns (re-use tag names if they fit, matching similar style guidelines):
${tasksSummary}

Recommend logical new tasks. Ensure they are relevant, distinct from existing ones, and nicely detailed.
`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          systemInstruction: "You are an expert productivity copilot and project planner. You suggest high-quality, practical, logical tasks matching existing tagging and formatting patterns. Avoid recommending carbon copies of existing tasks. Keep titles succinct and actionable.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: "Succinct, active task title. E.g. 'Draft marketing content plan' or 'Setup continuous deployment'. Max 65 chars.",
                },
                description: {
                  type: Type.STRING,
                  description: "Explanatory context under 180 characters outlining steps or motivation.",
                },
                priority: {
                  type: Type.STRING,
                  description: "Urgency rating. Must be strictly 'low', 'medium', or 'high'.",
                },
                dueDateDeltaDays: {
                  type: Type.INTEGER,
                  description: "Practical deadline as number of days from today. High priority should be 1-3. Others can be 2-8.",
                },
                tags: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.STRING,
                  },
                  description: "1 to 3 relevant lowercase hyphenated category tags. Adopt existing tag styles of user's active tasks if possible.",
                },
              },
              required: ["title", "description", "priority", "dueDateDeltaDays", "tags"],
            },
          },
        },
      });

      // Extract generated text safely
      const rawText = response.text;
      if (!rawText) {
        throw new Error("No suggestion text response retrieved from the Gemini model.");
      }

      // Parse JSON output
      const suggestions = JSON.parse(rawText.trim());
      return res.json({ suggestions });
    } catch (error: any) {
      console.error("Gemini task suggestions server failure:", error);
      return res.status(500).json({
        error: error.message || "Failed to retrieve suggestions from the productivity copilot.",
      });
    }
  });

  // Vite integration as middleware for dev, or static bundle server for production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    // Serve index.html for any remaining route handles
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server launched successfully and is listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
