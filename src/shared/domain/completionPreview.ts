export class CompletionPreview {
  private reasoning = '';
  private reasoningCharacters = 0;
  private messageContent = '';
  private messageCharactersReceived = 0;
  private truncated = false;
  private messageTruncated = false;
  private static readonly MAX_REASONING = 20_000;
  private static readonly MAX_MESSAGE = 20_000;

  /** Total characters received, even when the inspector only keeps a bounded excerpt. */
  get thinkingCharacters(): number { return this.reasoningCharacters; }
  get messageCharacters(): number { return this.messageCharactersReceived; }

  get text(): string {
    if (!this.truncated) return this.reasoning;
    const prefix = '… début du raisonnement tronqué dans l’inspecteur ; derniers caractères reçus :\n';
    return prefix + this.reasoning.slice(-(CompletionPreview.MAX_REASONING - prefix.length));
  }

  /** Final answer fragments only, without reasoning or NDJSON framing. */
  get message(): string {
    if (!this.messageTruncated) return this.messageContent;
    const suffix = '\n… message tronqué dans l’inspecteur';
    return this.messageContent.slice(0, CompletionPreview.MAX_MESSAGE - suffix.length) + suffix;
  }

  append({ thinking: thought, content: answer }: { thinking?: unknown; content?: unknown }): void {
    if (typeof thought === 'string' && thought) {
      this.reasoningCharacters += thought.length;
      this.reasoning = (this.reasoning + thought).slice(-CompletionPreview.MAX_REASONING);
      this.truncated = this.reasoningCharacters > CompletionPreview.MAX_REASONING;
    }
    if (typeof answer === 'string' && answer) {
      this.messageCharactersReceived += answer.length;
      const space = Math.max(0, CompletionPreview.MAX_MESSAGE - this.messageContent.length);
      if (answer.length > space) this.messageTruncated = true;
      this.messageContent += answer.slice(0, space);
    }
  }
}
