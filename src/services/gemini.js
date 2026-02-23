import { GoogleGenerativeAI } from '@google/generative-ai';
import { CSV_TOOL_DECLARATIONS } from './csvTools';
import { YOUTUBE_TOOL_DECLARATIONS } from './youtubeTools';

const genAI = new GoogleGenerativeAI(process.env.REACT_APP_GEMINI_API_KEY || '');

const MODEL = 'gemini-2.5-flash';

// Stay under 1M input token limit: cap history length and per-message size
const MAX_HISTORY_MESSAGES = 2; // last user + model turn only
const MAX_MESSAGE_CHARS = 800;
const MAX_NEW_MESSAGE_CHARS = 30_000; // hard cap on current message (includes CSV/JSON context)
const MAX_TOOL_RESULT_CHARS = 4_000; // strip large blobs before sending tool results back to model

function trimHistory(messages) {
  const trimmed = messages.slice(-MAX_HISTORY_MESSAGES);
  return trimmed.map((m) => ({
    role: m.role,
    content: typeof m.content === 'string' && m.content.length > MAX_MESSAGE_CHARS
      ? m.content.slice(0, MAX_MESSAGE_CHARS) + '… [truncated]'
      : (m.content || ''),
  }));
}

// Strip large blobs (base64 images, big arrays) from tool results before sending to model
function sanitizeForModel(result) {
  if (result == null) return result;
  if (typeof result === 'string') {
    return result.length > MAX_TOOL_RESULT_CHARS
      ? result.slice(0, MAX_TOOL_RESULT_CHARS) + '… [truncated]'
      : result;
  }
  if (Array.isArray(result)) {
    const str = JSON.stringify(result);
    return str.length > MAX_TOOL_RESULT_CHARS
      ? { _truncated: true, message: `Array with ${result.length} items (data displayed in chat)` }
      : result;
  }
  if (typeof result === 'object') {
    const copy = { ...result };
    if (copy.imageDataUrl) {
      copy.imageDataUrl = '[image displayed in chat]';
    }
    if (copy.data && Array.isArray(copy.data)) {
      copy.data = `[${copy.data.length} data points — chart displayed in chat]`;
    }
    const str = JSON.stringify(copy);
    return str.length > MAX_TOOL_RESULT_CHARS
      ? { _chartType: copy._chartType, message: 'Result displayed in chat', prompt: copy.prompt }
      : copy;
  }
  return result;
}

const SEARCH_TOOL = { googleSearch: {} };
const CODE_EXEC_TOOL = { codeExecution: {} };

export const CODE_KEYWORDS = /\b(plot|chart|graph|analyz|statistic|regression|correlat|histogram|visualiz|calculat|compute|run code|write code|execute|pandas|numpy|matplotlib|csv|data)\b/i;

let cachedPrompt = null;

async function loadSystemPrompt() {
  if (cachedPrompt) return cachedPrompt;
  try {
    const res = await fetch('/prompt_chat.txt');
    cachedPrompt = res.ok ? (await res.text()).trim() : '';
  } catch {
    cachedPrompt = '';
  }
  return cachedPrompt;
}

// Yields:
//   { type: 'text', text }           — streaming text chunks
//   { type: 'fullResponse', parts }  — when code was executed; replaces streamed text
//   { type: 'grounding', data }      — Google Search metadata
//
// fullResponse parts: { type: 'text'|'code'|'result'|'image', ... }
//
// useCodeExecution: pass true to use codeExecution tool (CSV/analysis),
//                   false (default) to use googleSearch tool.
// Note: Gemini does not support both tools simultaneously.
// userFullName: optional; if set, system prompt instructs the model to address the user by name.
export const streamChat = async function* (history, newMessage, imageParts = [], useCodeExecution = false, userFullName = '') {
  const systemInstruction = await loadSystemPrompt();
  const nameInstruction = userFullName
    ? `\n\nThe user's name is ${userFullName}. In your first message in this conversation, address them by their full name.`
    : '';
  const fullInstructionRaw = systemInstruction + nameInstruction;
  const MAX_SYSTEM_CHARS = 8000;
  const fullInstruction = fullInstructionRaw.length > MAX_SYSTEM_CHARS
    ? fullInstructionRaw.slice(0, MAX_SYSTEM_CHARS) + '\n\n[Instructions truncated.]'
    : fullInstructionRaw;
  const tools = useCodeExecution ? [CODE_EXEC_TOOL] : [SEARCH_TOOL];
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools,
  });

  const baseHistory = trimHistory(history).map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const chatHistory = fullInstruction
    ? [
        {
          role: 'user',
          parts: [{ text: `Follow these instructions in every response:\n\n${fullInstruction}` }],
        },
        { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
        ...baseHistory,
      ]
    : baseHistory;

  const chat = model.startChat({ history: chatHistory });

  const safeMessage = typeof newMessage === 'string' && newMessage.length > MAX_NEW_MESSAGE_CHARS
    ? newMessage.slice(0, MAX_NEW_MESSAGE_CHARS) + '\n\n[Truncated due to token limit.]'
    : newMessage;
  const parts = [
    { text: safeMessage },
    ...imageParts.map((img) => ({
      inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
    })),
  ].filter((p) => p.text !== undefined || p.inlineData !== undefined);

  const result = await chat.sendMessageStream(parts);

  // Stream text chunks for live display
  for await (const chunk of result.stream) {
    const chunkParts = chunk.candidates?.[0]?.content?.parts || [];
    for (const part of chunkParts) {
      if (part.text) yield { type: 'text', text: part.text };
    }
  }

  // After stream: inspect all response parts
  const response = await result.response;
  const allParts = response.candidates?.[0]?.content?.parts || [];

  const hasCodeExecution = allParts.some(
    (p) =>
      p.executableCode ||
      p.codeExecutionResult ||
      (p.inlineData && p.inlineData.mimeType?.startsWith('image/'))
  );

  if (hasCodeExecution) {
    // Build ordered structured parts to replace the streamed text
    const structuredParts = allParts
      .map((p) => {
        if (p.text) return { type: 'text', text: p.text };
        if (p.executableCode)
          return {
            type: 'code',
            language: p.executableCode.language || 'PYTHON',
            code: p.executableCode.code,
          };
        if (p.codeExecutionResult)
          return {
            type: 'result',
            outcome: p.codeExecutionResult.outcome,
            output: p.codeExecutionResult.output,
          };
        if (p.inlineData)
          return { type: 'image', mimeType: p.inlineData.mimeType, data: p.inlineData.data };
        return null;
      })
      .filter(Boolean);

    yield { type: 'fullResponse', parts: structuredParts };
  }

  // Grounding metadata (search sources)
  const grounding = response.candidates?.[0]?.groundingMetadata;
  if (grounding) {
    console.log('[Search grounding]', grounding);
    yield { type: 'grounding', data: grounding };
  }
};

// ── Function-calling chat for CSV tools ───────────────────────────────────────
// Gemini picks a tool + args → executeFn runs it client-side (free) → Gemini
// receives the result and returns a natural-language answer.
//
// executeFn(toolName, args) → plain JS object with the result
// Returns the final text response from the model.

export const chatWithCsvTools = async (history, newMessage, csvHeaders, executeFn, userFullName = '') => {
  const systemInstruction = await loadSystemPrompt();
  const nameInstruction = userFullName
    ? `\n\nThe user's name is ${userFullName}. In your first message in this conversation, address them by their full name.`
    : '';
  const fullInstructionRaw = systemInstruction + nameInstruction;
  const MAX_SYSTEM_CHARS = 8000;
  const fullInstruction = fullInstructionRaw.length > MAX_SYSTEM_CHARS
    ? fullInstructionRaw.slice(0, MAX_SYSTEM_CHARS) + '\n\n[Instructions truncated.]'
    : fullInstructionRaw;
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools: [{ functionDeclarations: CSV_TOOL_DECLARATIONS }],
  });

  const baseHistory = trimHistory(history).map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const chatHistory = fullInstruction
    ? [
        {
          role: 'user',
          parts: [{ text: `Follow these instructions in every response:\n\n${fullInstruction}` }],
        },
        { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
        ...baseHistory,
      ]
    : baseHistory;

  const chat = model.startChat({ history: chatHistory });

  const msgWithContext = csvHeaders?.length
    ? `[CSV columns: ${csvHeaders.join(', ')}]\n\n${newMessage}`
    : newMessage;
  const safeMsg = typeof msgWithContext === 'string' && msgWithContext.length > MAX_NEW_MESSAGE_CHARS
    ? msgWithContext.slice(0, MAX_NEW_MESSAGE_CHARS) + '\n\n[Truncated due to token limit.]'
    : msgWithContext;

  let response = (await chat.sendMessage(safeMsg)).response;

  // Accumulate chart payloads and a log of every tool call made
  const charts = [];
  const toolCalls = [];

  // Function-calling loop (Gemini may chain multiple tool calls)
  for (let round = 0; round < 5; round++) {
    const parts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = parts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    console.log('[CSV Tool]', name, args);
    const toolResult = await Promise.resolve(executeFn(name, args));
    console.log('[CSV Tool result]', toolResult);

    // Log the call for persistence
    toolCalls.push({ name, args, result: toolResult });

    // Capture chart payloads so the UI can render them
    if (toolResult?._chartType) {
      charts.push(toolResult);
    }

    response = (
      await chat.sendMessage([
        { functionResponse: { name, response: { result: sanitizeForModel(toolResult) } } },
      ])
    ).response;
  }

  return { text: response.text(), charts, toolCalls };
};

// ── Function-calling chat for YouTube/JSON tools ───────────────────────────────
export const chatWithYoutubeTools = async (history, newMessage, jsonContextSummary, executeFn, userFullName = '') => {
  const systemInstruction = await loadSystemPrompt();
  const nameInstruction = userFullName
    ? `\n\nThe user's name is ${userFullName}. In your first message in this conversation, address them by their full name.`
    : '';
  const fullInstructionRaw = systemInstruction + nameInstruction;
  const MAX_SYSTEM_CHARS = 8000;
  const fullInstruction = fullInstructionRaw.length > MAX_SYSTEM_CHARS
    ? fullInstructionRaw.slice(0, MAX_SYSTEM_CHARS) + '\n\n[Instructions truncated.]'
    : fullInstructionRaw;
  const model = genAI.getGenerativeModel({
    model: MODEL,
    tools: [{ functionDeclarations: YOUTUBE_TOOL_DECLARATIONS }],
  });

  const baseHistory = trimHistory(history).map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const chatHistory = fullInstruction
    ? [
        {
          role: 'user',
          parts: [{ text: `Follow these instructions in every response:\n\n${fullInstruction}` }],
        },
        { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
        ...baseHistory,
      ]
    : baseHistory;

  const chat = model.startChat({ history: chatHistory });

  const msgWithContext = jsonContextSummary ? `[Channel JSON loaded. ${jsonContextSummary}]\n\n${newMessage}` : newMessage;
  const safeMsg = typeof msgWithContext === 'string' && msgWithContext.length > MAX_NEW_MESSAGE_CHARS
    ? msgWithContext.slice(0, MAX_NEW_MESSAGE_CHARS) + '\n\n[Truncated due to token limit.]'
    : msgWithContext;

  let response = (await chat.sendMessage(safeMsg)).response;

  const charts = [];
  const toolCalls = [];

  for (let round = 0; round < 8; round++) {
    const parts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = parts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    const toolResult = await Promise.resolve(executeFn(name, args));
    toolCalls.push({ name, args, result: toolResult });
    if (toolResult?._chartType) charts.push(toolResult);

    response = (
      await chat.sendMessage([
        { functionResponse: { name, response: { result: sanitizeForModel(toolResult) } } },
      ])
    ).response;
  }

  return { text: response.text(), charts, toolCalls };
};
