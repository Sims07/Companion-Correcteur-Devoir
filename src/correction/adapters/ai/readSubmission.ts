import { buildSubjectReferencePrompt, buildStudentIdentityFallbackPrompt, buildTeacherAnnotationRepairPrompt } from './prompts/visionPrompts.ts';
import { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt } from './prompts/visionPrompts.ts';
import type { GradingProvider, GradingRequest, ImageInput, GradingModelSettings } from '../../ports/aiProvider.ts';
import { parseStudentIdentityResponse } from '../../domain/studentIdentity.ts';
import { SCIENTIFIC_DIAGRAM_MAIN_TITLE_RULE } from '../../domain/scientificDiagramObservation.ts';
import { parseModelJson } from '../../../shared/domain/modelJson.ts';
import { cropStudentIdentityHeader } from './studentIdentityImage.ts';
import { formatTeacherAnnotations, isDeletionOnlyTranscription, parseTeacherAnnotationDetection, removeConfirmedTeacherAnnotation, type TeacherAnnotationReviewCandidate } from '../../domain/teacherAnnotations.ts';
import { cleanTranscription } from './generationStream.ts';
import { gradingSchemas } from './gradingSchemas.ts';
import { createGradingStream } from './gradingStream.ts';

interface ReadSubmissionInput {
  request: GradingRequest;
  onStage: Parameters<GradingProvider['generate']>[2];
  sendStream: ReturnType<typeof createGradingStream>;
  visionModel: string;
  providerImage: (image: ImageInput) => string;
  onChunk: Parameters<GradingProvider['generate']>[1];
  settings: GradingModelSettings;
  onTranscription: Parameters<GradingProvider['generate']>[3];
  identitySchema: ReturnType<typeof gradingSchemas>['identitySchema'];
  signal: AbortSignal | undefined;
  directVisualDecision: boolean;
  onProgress: Parameters<GradingProvider['generate']>[7];
  rubricCriteriaForSchema: ReturnType<typeof gradingSchemas>['rubricCriteriaForSchema'];
  annotationSchema: ReturnType<typeof gradingSchemas>['annotationSchema'];
  onTeacherAnnotationReview: Parameters<GradingProvider['generate']>[6];
}

export async function readSubmission({
  request, onStage, sendStream, visionModel, providerImage, onChunk, settings, onTranscription,
  identitySchema, signal, directVisualDecision, onProgress, rubricCriteriaForSchema, annotationSchema,
  onTeacherAnnotationReview,
}: ReadSubmissionInput) {
  let subjectTranscription = request.subjectTranscription;
  const subjectImages = request.subjectImages ?? [];
  if (!subjectTranscription && subjectImages.length > 0) {
    onStage?.('reading');
    const subjectPages: string[] = [];
    for (const [index, image] of subjectImages.entries()) {
      const pageLabel = image.fileName || `sujet page ${index + 1}`;
      let subjectTruncated = false;
      const pageText = await sendStream(visionModel, buildSubjectReferencePrompt(pageLabel, request.referenceIncludesCorrection), [providerImage(image)], onChunk, false, false, {
        kind: 'vision', stage: 'reading', promptId: 'vision.subject-reference', intent: 'Lire et transcrire une page du sujet', context: `${pageLabel} · page ${index + 1}/${subjectImages.length}`, temperature: 0,
        generationTokenLimit: Math.min(2048, Math.max(128, Math.floor(settings.transcriptionTokenLimit ?? 2048))),
        stop: ['\n\n\n\n'], repeatPenalty: settings.transcriptionRepeatPenalty ?? 1.05,
        allowTruncated: true,
        onDoneReason: (reason) => { subjectTruncated = reason === 'length'; },
        onSuspiciousStop: () => { subjectTruncated = true; },
      });
      const subjectStopReached = /(?:\r?\n){4}$/.test(pageText);
      const cleanedSubjectText = cleanTranscription(pageText);
      subjectPages.push(`[ ${pageLabel} ]\n${cleanedSubjectText}${subjectTruncated || subjectStopReached ? ' [LECTURE DOUTEUSE : transcription possiblement interrompue par une longue zone blanche ou la limite de génération]' : ''}`);
    }
    subjectTranscription = subjectPages.join('\n\n');
    onTranscription?.(subjectTranscription, 'subject');
  }

  if (request.subjectOnly) {
    if (!subjectTranscription?.trim()) throw new Error('La transcription du sujet est vide : aucune correction ne peut en dépendre.');
    return { result: subjectTranscription };
  }

  let transcription = request.transcription;
  const annotationImages = request.teacherAnnotationImages ?? request.images ?? [];
  const detectedTeacherAnnotations: Array<{ page: number; annotations: ReturnType<typeof parseTeacherAnnotationDetection>['annotations'] }> = [];
  const pageTranscriptions: Array<{ pageLabel: string; pageText: string; doubtfulMarker: string }> = [];
  if (request.identifyStudent && !transcription && (request.identityImage ?? request.images?.[0])) {
    onStage?.('reading');
    try {
      const headerImage = await cropStudentIdentityHeader((request.identityImage ?? request.images?.[0])!);
      let identityResponse: string;
      try {
        identityResponse = await sendStream(
          visionModel,
          buildStudentIdentityPrompt(),
          [providerImage(headerImage)],
          undefined,
          identitySchema,
          false,
          {
            kind: 'vision',
            stage: 'reading',
            purpose: 'student-identity',
            promptId: 'vision.student-identity',
            intent: 'Identifier l’étudiant',
            context: 'Première page · bande supérieure · en-tête gauche et droit',
            temperature: 0,
            generationTokenLimit: 256,
            allowTruncated: true,
          },
        );
        parseModelJson(identityResponse);
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : String(cause);
        if (signal?.aborted || !/JSON|réponse vide|message\.content vide|Réponse tronquée/i.test(reason)) throw cause;
        // Some smaller vision models stop without a final message under strict
        // schema decoding. Retry once on the *same cropped header* in JSON mode.
        identityResponse = await sendStream(
          visionModel,
          buildStudentIdentityFallbackPrompt(),
          [providerImage(headerImage)],
          undefined,
          true,
          false,
          {
            kind: 'vision',
            stage: 'reading',
            purpose: 'student-identity',
            promptId: 'vision.student-identity-fallback',
            intent: 'Réessayer l’identification de l’étudiant',
            context: 'Première page · en-tête recadré',
            temperature: 0,
            generationTokenLimit: 256,
            allowTruncated: true,
          },
        );
      }
      const identity = parseStudentIdentityResponse(identityResponse);
      if (identity) onTranscription?.(JSON.stringify(identity), 'identity');
      else onTranscription?.('Identification de l’étudiant non exploitable : les champs d’identité restent à confirmer.', 'warning');
    } catch (cause) {
      onTranscription?.(`Identification de l’étudiant non effectuée : ${cause instanceof Error ? cause.message : 'réponse invalide'}. La correction continue sans identité.`, 'warning');
    }
  }

  if (!transcription && !directVisualDecision) {
    onStage?.('reading');
    onProgress?.({ type: 'phase', phase: 'reading' });

    for (const [index, image] of (request.images ?? []).entries()) {
      onProgress?.({ type: 'page', pageIndex: request.pageNumbers?.[index] ?? index + 1, pageTotal: request.totalPageCount ?? request.images?.length ?? 0, status: 'started' });
      const pageLabel = image.fileName || `page ${index + 1}`;
      let transcriptionTruncated = false;
      const transcriptionLimit = Math.min(2048, Math.max(128, Math.floor(settings.transcriptionTokenLimit ?? 2048)));
      const pageTranscription = await sendStream(
        visionModel,
        buildTranscriptionPrompt(visionModel, settings.transcriptionPromptMode)
          + (rubricCriteriaForSchema.some(c => c.analysisMode === 'scientific-diagram')
            ? '\n' + SCIENTIFIC_DIAGRAM_MAIN_TITLE_RULE + '\nLors de la transcription, indique la position relative du titre principal (au-dessus/sous l’ensemble) et des noms de phases sous leurs cellules uniquement si visible ; ne déduis aucune position non observée.' : '')
          + (rubricCriteriaForSchema.some(c => c.correctionContract?.question)
          ? '\nSi un numéro de question est clairement visible, conserve-le sur une ligne « Question N ». Sépare l’énoncé imprimé de la réponse manuscrite par « Réponse : ». Ne crée aucun numéro ni réponse absents. Une suite de réponse sur une autre page reste une suite : ne répète pas les repères si aucun nouveau numéro n’est visible.' : ''),
        [providerImage(image)],
        undefined,
        false,
        false,
        {
          kind: 'vision', stage: 'reading', promptId: 'vision.copy-transcription', intent: 'Lire et transcrire une page de copie', context: `${pageLabel} · page ${request.pageNumbers?.[index] ?? index + 1}/${request.totalPageCount ?? request.images?.length ?? 0}`, pageIndex: request.pageNumbers?.[index] ?? index + 1, temperature: 0,
          generationTokenLimit: transcriptionLimit,
          stop: ['\n\n\n\n'],
          repeatPenalty: settings.transcriptionRepeatPenalty ?? 1.05,
          allowTruncated: true,
          onDoneReason: (reason) => { transcriptionTruncated = reason === 'length'; },
          onSuspiciousStop: () => { transcriptionTruncated = true; },
        },
      );
      if (/(?:\r?\n){4}$/.test(pageTranscription)) transcriptionTruncated = true;
      const pageText = cleanTranscription(pageTranscription);
      if (!pageText) throw new Error(`Aucun texte n’a pu être lu sur ${pageLabel}.`);
      const doubtfulMarker = transcriptionTruncated ? ' [LECTURE DOUTEUSE : transcription possiblement interrompue par une longue zone blanche ou la limite de génération]' : '';
      pageTranscriptions.push({ pageLabel, pageText, doubtfulMarker });
      onProgress?.({ type: 'page', pageIndex: request.pageNumbers?.[index] ?? index + 1, pageTotal: request.totalPageCount ?? request.images?.length ?? 0, status: transcriptionTruncated ? 'doubtful' : 'completed' });
    }
    transcription = pageTranscriptions.map(({ pageLabel, pageText, doubtfulMarker }) => [`[ ${pageLabel} ]`, pageText + doubtfulMarker].join('\n')).join('\n\n');
  }

  if (request.detectTeacherAnnotations && !request.visionOnly && !request.transcription) {
    const dedicatedOcr = settings.transcriptionPromptMode === 'ocr'
      || (settings.transcriptionPromptMode !== 'general' && /(?:glm[-_]?ocr|ocr[-_]?model|paddleocr|dots[-_]?ocr)/i.test(visionModel));
    if (dedicatedOcr) {
      const warning = 'Détection des annotations non effectuée : le modèle de lecture OCR dédié ne sait pas identifier les annotations du professeur. Elles n’ont pas été retirées ; aucune note ne peut être calculée sur cette copie.';
      onTranscription?.(warning, 'warning');
      throw new Error(warning);
    }
    for (const [index, image] of annotationImages.entries()) {
      const pageNumber = request.teacherAnnotationPageNumbers?.[index] ?? index + 1;
      const originalPageText = pageTranscriptions[index]?.pageText ?? '';
      let annotationResponse: string;
      try {
        annotationResponse = await sendStream(visionModel, buildTeacherAnnotationPrompt(originalPageText), [providerImage(image)], undefined, annotationSchema, false, {
          kind: 'vision', stage: 'reading', promptId: 'vision.teacher-annotations', temperature: 0, generationTokenLimit: 2048,
        });
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : 'erreur inconnue du modèle de lecture';
        const warning = `Détection des annotations non effectuée sur la page ${pageNumber} : elles n'ont pas été retirées. ${detail}`;
        onTranscription?.(warning, 'warning');
        // Fail closed: teacher markings must never be graded as student evidence.
        throw new Error(warning);
      }
      let detection = parseTeacherAnnotationDetection(annotationResponse);
      if (!detection.studentTranscription) {
        const repairPrompt = buildTeacherAnnotationRepairPrompt(originalPageText, annotationResponse);
        try {
          const repaired = await sendStream(visionModel, repairPrompt, [providerImage(image)], undefined, annotationSchema, false, { kind: 'vision', stage: 'reading', promptId: 'vision.teacher-annotations-repair', temperature: 0, generationTokenLimit: 1024, allowTruncated: true, intent: 'Réparer la détection des annotations', context: 'Page ' + pageNumber });
          detection = parseTeacherAnnotationDetection(repaired);
        } catch (repairCause) {
          const warning = `Détection des annotations non exploitable sur la page ${pageNumber} : ${repairCause instanceof Error ? repairCause.message : 'réponse invalide'}. La transcription initiale est conservée uniquement pour vérification ; la correction est interrompue.`;
          onTranscription?.(warning, 'warning');
          throw new Error(warning);
        }
      }
      if (detection.invalidAnnotationCount > 0) {
        onTranscription?.(`Page ${pageNumber} : ${detection.invalidAnnotationCount} annotation(s) au format invalide ont été ignorées ; les autres annotations restent vérifiables.`, 'warning');
      }
      if (!detection.studentTranscription) {
        const warning = `Détection des annotations non exploitable sur la page ${pageNumber} : la transcription nettoyée est absente. La correction ne peut pas continuer sans transcription fiable.`;
        onTranscription?.(warning, 'warning');
        // No grading is safe with an unverified teacher-marking removal.
        throw new Error(warning);
      }
      if (!isDeletionOnlyTranscription(originalPageText, detection.studentTranscription)) {
        const warning = `Transcription nettoyée rejetée sur la page ${pageNumber} : le modèle a ajouté, reformulé ou réordonné du texte. Les annotations n'ont pas été retirées ; aucune note ne peut être calculée.`;
        onTranscription?.(warning, 'warning');
        throw new Error(warning);
      }
      const retainedProfessorText = detection.annotations.filter((annotation) =>
        annotation.text.trim().length > 0
        && annotation.confidence === 'high'
        && originalPageText.includes(annotation.text)
        && detection.studentTranscription!.includes(annotation.text));
      if (retainedProfessorText.length > 0) {
        const warning = `Une annotation détectée n’a pas été retirée de la transcription de la page ${pageNumber}. Aucune note ne peut être calculée tant que le texte du professeur subsiste.`;
        onTranscription?.(warning, 'warning');
        throw new Error(warning);
      }
      if (detection.annotations.length) detectedTeacherAnnotations.push({ page: pageNumber, annotations: detection.annotations });
      if (pageTranscriptions[index]) pageTranscriptions[index].pageText = detection.studentTranscription;
      const uncertainAnnotations = detection.annotations.filter((annotation) => annotation.confidence !== 'high');
      if (uncertainAnnotations.length > 0) {
        onTranscription?.(formatTeacherAnnotations(uncertainAnnotations), 'annotations');
        if (!onTeacherAnnotationReview) {
          const warning = `La page ${pageNumber} contient ${uncertainAnnotations.length} annotation(s) de confiance moyenne ou faible. Une confirmation de l’enseignant est nécessaire avant toute notation.`;
          onTranscription?.(warning, 'warning');
          throw new Error(warning);
        }
        const candidates: TeacherAnnotationReviewCandidate[] = uncertainAnnotations.map((annotation, candidateIndex) => ({
          ...annotation,
          id: `page-${pageNumber}-annotation-${candidateIndex + 1}`,
          page: pageNumber,
        }));
        const decisions = await onTeacherAnnotationReview(candidates);
        const confirmedIds = new Set(decisions.filter((decision) => decision.confirmed).map((decision) => decision.id));
        for (const candidate of candidates) {
          if (!confirmedIds.has(candidate.id)) continue;
          const currentText = pageTranscriptions[index]?.pageText ?? detection.studentTranscription;
          const cleanedText = removeConfirmedTeacherAnnotation(currentText, candidate.text);
          if (cleanedText === currentText || !isDeletionOnlyTranscription(currentText, cleanedText)) {
            const warning = `L’annotation de la page ${pageNumber} ne peut pas être retirée sans ambiguïté. Aucune note ne peut être calculée.`;
            onTranscription?.(warning, 'warning');
            throw new Error(warning);
          }
          if (pageTranscriptions[index]) pageTranscriptions[index].pageText = cleanedText;
        }
      }
    }
  }

  if (pageTranscriptions.length > 0) {
    transcription = pageTranscriptions.map(({ pageLabel, pageText, doubtfulMarker }) => [
      `[ ${pageLabel} ]`, pageText + doubtfulMarker,
    ].join('\n')).join('\n\n');
    onTranscription?.(transcription, 'copy');
  }

  // A vision benchmark stops after transcription: it must not call the analysis model.
  // This keeps the two model roles independently measurable.
  if (request.visionOnly) return { result: transcription ?? '' };

  const teacherAnnotationsText = detectedTeacherAnnotations.length ? formatTeacherAnnotations(detectedTeacherAnnotations.flatMap((page) => page.annotations.map((annotation) => ({ ...annotation, location: `Page ${page.page} · ${annotation.location}` })))) : '';
  if (teacherAnnotationsText) onTranscription?.(teacherAnnotationsText, 'annotations');
  return { transcription, subjectTranscription };
}
