import { GoogleGenAI } from '@google/genai';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface SymptomAnalysisResult {
  language: string;
  symptoms: string[];
  symptomSummary: string;
  recommendedSpecialties: string[];
  priority: 'emergency' | 'high' | 'moderate' | 'routine' | 'unclassified';
  redFlagDetected: boolean;
  requiresClinicalReview: boolean;
  additionalQuestions: string[];
}

export async function analyzeSymptomsWithGemini(input: {
  symptoms: string;
  duration?: string;
  severity?: string;
  language?: string;
  additionalInfo?: string;
}): Promise<SymptomAnalysisResult> {
  const ai = getGeminiClient();

  const prompt = [
    `Patient-reported symptoms: ${input.symptoms}`,
    input.duration ? `Duration: ${input.duration}` : '',
    input.severity ? `Self-reported severity: ${input.severity}` : '',
    input.language ? `Reported language hint: ${input.language}` : '',
    input.additionalInfo ? `Additional notes: ${input.additionalInfo}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    store: false,
    system_instruction:
      'You are a careful clinical intake assistant for Aarogya, a rural telemedicine platform in India supporting Telugu and English. ' +
      'Extract symptoms, identify the language, summarize clearly in plain English (and keep original Telugu terms in parentheses when helpful), ' +
      'recommend relevant medical specialties for routing (e.g., General Medicine, Pediatrics, Cardiology, Gynecology, Dermatology, Orthopedics, ENT), ' +
      'classify advisory triage priority as one of: emergency, high, moderate, routine, unclassified. ' +
      'Set redFlagDetected to true for potential emergency warning signs (chest pain, difficulty breathing, unconsciousness, seizure, stroke signs, severe bleeding, poisoning, severe acute distress). ' +
      'CRITICAL: Never diagnose a disease, never prescribe medications, always set requiresClinicalReview to true, and list 2-4 helpful clarifying questions for the doctor.',
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          language: { type: 'string' },
          symptoms: { type: 'array', items: { type: 'string' } },
          symptomSummary: { type: 'string' },
          recommendedSpecialties: { type: 'array', items: { type: 'string' } },
          priority: {
            type: 'string',
            enum: ['emergency', 'high', 'moderate', 'routine', 'unclassified'],
          },
          redFlagDetected: { type: 'boolean' },
          requiresClinicalReview: { type: 'boolean' },
          additionalQuestions: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'language',
          'symptoms',
          'symptomSummary',
          'recommendedSpecialties',
          'priority',
          'redFlagDetected',
          'requiresClinicalReview',
          'additionalQuestions',
        ],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response for symptom analysis.');
  }

  const parsed = JSON.parse(text) as SymptomAnalysisResult;
  return {
    language: parsed.language || input.language || 'en',
    symptoms: Array.isArray(parsed.symptoms) ? parsed.symptoms : [],
    symptomSummary: parsed.symptomSummary || '',
    recommendedSpecialties: Array.isArray(parsed.recommendedSpecialties)
      ? parsed.recommendedSpecialties
      : ['General Medicine'],
    priority: ['emergency', 'high', 'moderate', 'routine', 'unclassified'].includes(parsed.priority)
      ? parsed.priority
      : 'unclassified',
    redFlagDetected: Boolean(parsed.redFlagDetected),
    requiresClinicalReview: true,
    additionalQuestions: Array.isArray(parsed.additionalQuestions)
      ? parsed.additionalQuestions
      : [],
  };
}

export interface ConsultationDraftResult {
  symptoms: string;
  duration: string;
  medicalHistory: string;
  doctorObservations: string;
  discussionSummary: string;
  medicalSuggestions: string;
  medicationInstructions: string;
  recommendedFollowUpDate: string;
  needsConfirmation: string[];
}

export async function generateConsultationDraftWithGemini(input: {
  transcript: string;
  patientName: string;
  patientCode: string;
  doctorName: string;
  initialSymptoms: string;
}): Promise<ConsultationDraftResult> {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: [
      `Patient: ${input.patientName} (${input.patientCode})`,
      `Doctor: ${input.doctorName}`,
      `Pre-call symptoms: ${input.initialSymptoms}`,
      `Consent-based consultation transcript (Telugu/English):\n${input.transcript}`,
    ].join('\n\n'),
    store: false,
    system_instruction:
      'You create structured draft clinical documentation for a doctor to review and edit after a telemedicine consultation. ' +
      'NEVER invent facts, observations, diagnoses, or medications not explicitly stated in the transcript or pre-call notes. ' +
      'If a field was not discussed, write "Not discussed — confirm with doctor". ' +
      'List anything ambiguous or missing in needsConfirmation.',
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          symptoms: { type: 'string' },
          duration: { type: 'string' },
          medicalHistory: { type: 'string' },
          doctorObservations: { type: 'string' },
          discussionSummary: { type: 'string' },
          medicalSuggestions: { type: 'string' },
          medicationInstructions: { type: 'string' },
          recommendedFollowUpDate: { type: 'string' },
          needsConfirmation: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'symptoms',
          'duration',
          'medicalHistory',
          'doctorObservations',
          'discussionSummary',
          'medicalSuggestions',
          'medicationInstructions',
          'recommendedFollowUpDate',
          'needsConfirmation',
        ],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response for consultation summary.');
  }
  return JSON.parse(text) as ConsultationDraftResult;
}
