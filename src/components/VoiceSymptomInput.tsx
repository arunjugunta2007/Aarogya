import React, { useRef, useState, useEffect } from 'react';
import { Mic, Square, Trash2, AlertCircle } from 'lucide-react';

interface VoiceSymptomInputProps {
  value: string;
  onChange: (val: string) => void;
  speechLang: 'te-IN' | 'en-IN';
  onLanguageChange: (lang: 'te-IN' | 'en-IN') => void;
  placeholder?: string;
}

export const VoiceSymptomInput: React.FC<VoiceSymptomInputProps> = ({
  value,
  onChange,
  speechLang,
  onLanguageChange,
  placeholder = 'Describe your symptoms in Telugu or English...',
}) => {
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const valueRef = useRef<string>(value);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      : null;

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const startRecording = () => {
    setSpeechError(null);
    if (!SpeechRecognitionCtor) {
      setSpeechError(
        'Voice recognition is not supported in this browser. Please type your symptoms directly below.'
      );
      return;
    }

    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = speechLang;
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (event: any) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalChunk += transcript + ' ';
          } else {
            interimChunk += transcript;
          }
        }
        if (finalChunk) {
          const current = valueRef.current.trim();
          const next = (current ? `${current} ` : '') + finalChunk.trim();
          valueRef.current = next;
          onChange(next);
        }
        setInterim(interimChunk);
      };

      rec.onerror = (event: any) => {
        if (event.error === 'not-allowed') {
          setSpeechError(
            'Microphone access was denied. Please allow microphone permission or type your symptoms below.'
          );
        } else {
          setSpeechError(`Speech capture paused (${event.error}). You can retry or type below.`);
        }
        setRecording(false);
        setInterim('');
      };

      rec.onend = () => {
        setRecording(false);
        setInterim('');
      };

      recognitionRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setSpeechError('Could not start microphone capture. Please type your symptoms below.');
      setRecording(false);
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    setRecording(false);
    setInterim('');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg">
          <button
            type="button"
            onClick={() => onLanguageChange('en-IN')}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
              speechLang === 'en-IN'
                ? 'bg-white text-[#101114] shadow-sm'
                : 'text-[#727780] hover:text-[#101114]'
            }`}
          >
            English (en-IN)
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange('te-IN')}
            className={`px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
              speechLang === 'te-IN'
                ? 'bg-white text-[#101114] shadow-sm'
                : 'text-[#727780] hover:text-[#101114]'
            }`}
          >
            తెలుగు (te-IN)
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!recording ? (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex items-center gap-2 rounded-full bg-[#2457D6] text-white px-4 py-2 text-[13px] font-medium hover:bg-[#1E47B0] transition-colors cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              Start Voice Input
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2 rounded-full bg-[#DC2626] text-white px-4 py-2 text-[13px] font-medium hover:bg-red-700 transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop Recording
            </button>
          )}
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setInterim('');
              }}
              className="p-2 rounded-full border border-[#E5E7EB] text-[#727780] hover:text-[#101114] cursor-pointer"
              aria-label="Clear symptoms text"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {speechError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>{speechError}</span>
        </div>
      )}

      {recording && (
        <p className="text-[12px] font-medium text-[#DC2626]">
          Listening in {speechLang === 'te-IN' ? 'Telugu (te-IN)' : 'English (en-IN)'}... {interim && `"${interim}"`}
        </p>
      )}

      <textarea
        rows={5}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-[#D1D5DB] bg-white p-4 text-[15px] leading-[1.6] text-[#101114] placeholder:text-[#9AA0A6] focus:border-[#2457D6] focus:outline-none focus:ring-2 focus:ring-[#2457D6]/15"
      />
    </div>
  );
};
