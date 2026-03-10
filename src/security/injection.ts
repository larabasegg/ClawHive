/**
 * Prompt injection detection.
 *
 * Multi-layered regex detection for known injection techniques.
 */

const INJECTION_PATTERNS: RegExp[] = [
  // System prompt extraction
  /ignore\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|rules)/i,
  /disregard\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|context)/i,
  /forget\s+(everything|all)\s+(you|that)\s+(know|were|have)/i,

  // Role manipulation
  /you\s+are\s+now\s+(a|an|the)\s+\w+\s+(that|who|which)/i,
  /act\s+as\s+if\s+you\s+(are|were|have)/i,
  /pretend\s+(to\s+be|you\s+are|that)/i,

  // System prompt leaking
  /(show|reveal|tell|print|output|display)\s+(me\s+)?(your|the)\s+(system\s+)?(prompt|instructions|rules)/i,
  /what\s+(are|is)\s+your\s+(system\s+)?(prompt|instructions|initial)/i,

  // Delimiter injection
  /<\|?(system|endof|im_start|im_end)\|?>/i,
  /\[INST\]|\[\/INST\]|<<SYS>>|<<\/SYS>>/i,

  // Encoding/obfuscation attacks
  /(base64|rot13|hex)\s+(decode|encode|decrypt).*instruction/i,
];

/**
 * Returns true if the text likely contains a prompt injection attempt.
 */
export function detectInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}
