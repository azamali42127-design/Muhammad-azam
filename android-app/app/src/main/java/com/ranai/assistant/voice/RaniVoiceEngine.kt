package com.ranai.assistant.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import com.ranai.assistant.core.RaniLanguage
import java.util.Locale

class RaniVoiceEngine(private val context: Context) {
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeak: Pair<String, RaniLanguage>? = null

    init {
        tts = TextToSpeech(context) { status ->
            ttsReady = (status == TextToSpeech.SUCCESS)
            if (ttsReady) {
                pendingSpeak?.let { (text, lang) ->
                    pendingSpeak = null
                    speak(text, lang)
                }
            }
        }
    }

    fun startListening(
        language: RaniLanguage,
        onResult: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            onError("इस फ़ोन में वॉइस पहचान सेवा उपलब्ध नहीं है।")
            return
        }
        try {
            speechRecognizer?.destroy()
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) {
                        val msg = when (error) {
                            SpeechRecognizer.ERROR_NETWORK,
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                                "इंटरनेट की दिक्कत है। कृपया नेटवर्क जांचें और दोबारा बोलें।"
                            SpeechRecognizer.ERROR_NO_MATCH,
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                                "आवाज़ साफ़ सुनाई नहीं दी। कृपया दोबारा बोलें।"
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                                "माइक्रोफ़ोन की अनुमति नहीं मिली है।"
                            else -> "आवाज़ पहचानने में दिक्कत आई (कोड $error)।"
                        }
                        onError(msg)
                    }

                    override fun onResults(results: Bundle?) {
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        onResult(matches?.firstOrNull().orEmpty())
                    }

                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }

            val localeTag = when (language) {
                RaniLanguage.URDU -> "ur-PK"
                RaniLanguage.HINDI, RaniLanguage.AUTO -> "hi-IN"
                else -> "en-US"
            }

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, localeTag)
            }
            speechRecognizer?.startListening(intent)
        } catch (_: Exception) {
            onError("माइक्रोफ़ोन शुरू करने में दिक्कत आई। कृपया दोबारा कोशिश करें।")
        }
    }

    fun stopListening() {
        try {
            speechRecognizer?.stopListening()
        } catch (_: Exception) {
        }
    }

    fun speak(text: String, language: RaniLanguage = RaniLanguage.HINDI, speechRate: Float = 1.0f) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        if (!ttsReady) {
            pendingSpeak = clean to language
            return
        }
        try {
            val locale = when (language) {
                RaniLanguage.URDU -> Locale("ur", "PK")
                RaniLanguage.HINDI, RaniLanguage.AUTO -> Locale("hi", "IN")
                RaniLanguage.ROMAN_URDU -> Locale("hi", "IN")
                RaniLanguage.ENGLISH -> Locale.US
            }
            tts?.language = locale
            tts?.setSpeechRate(speechRate)
            tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "rani_utterance_${System.currentTimeMillis()}")
        } catch (_: Exception) {
            // Non-fatal: never crash if TTS engine throws
        }
    }

    fun stopSpeaking() {
        try {
            tts?.stop()
        } catch (_: Exception) {
        }
    }

    fun release() {
        try {
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        try {
            tts?.shutdown()
        } catch (_: Exception) {
        }
    }
}
