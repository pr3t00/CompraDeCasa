import { FIELD_LIMITS, ParseReceiptResult, ParsedReceiptLine } from '../types';
import { parseDecimalInput, round2, round3 } from './format';

/**
 * Tolerant parser for Gemini receipt extraction output:
 * DESCRICAO_DO_PRODUTO | QUANTIDADE | PRECO_UNITARIO | PRECO_TOTAL
 * Handles extra spaces, markdown fences, header lines, R$, comma decimals, etc.
 */
export function parseGeminiReceiptText(rawText: string): ParseReceiptResult {
  const items: ParsedReceiptLine[] = [];
  const errors: { lineNumber: number; raw: string; reason: string }[] = [];

  const lines = rawText.split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const trimmed = rawLine.trim();

    // Ignore empty lines or markdown code block fences
    if (!trimmed || trimmed.startsWith('```') || /^[-_=| ]+$/.test(trimmed)) {
      return;
    }

    // Strip optional leading bullet or numbering like "1. " or "- "
    const cleanedLine = trimmed.replace(/^(\d+[.)]\s+|[-*•]\s+)/, '').trim();
    // Strip optional leading/trailing pipe from markdown tables
    const unbordered = cleanedLine.replace(/^\|/, '').replace(/\|$/, '').trim();

    const parts = unbordered.split('|').map((p) => p.trim());

    if (parts.length < 3) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: 'Formato inválido (esperado 4 colunas separadas por "|").',
      });
      return;
    }

    // Skip accidental header row
    const upperDesc = parts[0].toUpperCase();
    if (
      upperDesc.includes('DESCRICAO_DO_PRODUTO') ||
      upperDesc === 'DESCRICAO' ||
      upperDesc === 'DESCRIÇÃO' ||
      upperDesc === 'PRODUTO'
    ) {
      return;
    }

    const description = parts[0].replace(/\s+/g, ' ').trim().slice(0, FIELD_LIMITS.RECEIPT_TEXT_MAX);
    if (!description) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: 'Descrição do produto vazia.',
      });
      return;
    }

    // Remove common unit suffixes inside quantity like "1.350 kg" or "2 un"
    const qtyRaw = parts[1].replace(/[a-zA-Z]+$/g, '').trim();
    const quantity = parseDecimalInput(qtyRaw);
    const unitPrice = parseDecimalInput(parts[2]);
    let totalPrice = parts.length >= 4 ? parseDecimalInput(parts[3]) : NaN;

    if (!Number.isFinite(quantity) || quantity <= 0) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: `Quantidade inválida: "${parts[1]}".`,
      });
      return;
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: `Preço unitário inválido: "${parts[2]}".`,
      });
      return;
    }

    if (!Number.isFinite(totalPrice) || totalPrice < 0) {
      if (parts.length === 3) {
        totalPrice = round2(quantity * unitPrice);
      } else {
        errors.push({
          lineNumber,
          raw: trimmed,
          reason: `Preço total inválido: "${parts[3]}".`,
        });
        return;
      }
    }

    const parsed: ParsedReceiptLine = {
      lineNumber,
      raw: trimmed,
      description,
      quantity: round3(quantity),
      unitPrice: round2(unitPrice),
      totalPrice: round2(totalPrice),
    };
    items.push(parsed);
  });

  return { items, errors };
}
