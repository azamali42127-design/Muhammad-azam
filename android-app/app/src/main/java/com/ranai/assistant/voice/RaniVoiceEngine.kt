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

/**
 * Native 16kHz mono PCM16 microphone capture for real-time full-duplex Live Voice WebSocket calls.
 * Matches backend /ws/live contract: {"audio":"<base64 pcm16le>"} at audio/pcm;rate=16000.
 */
class LiveMicPcmStreamer {
    @Volatile
    private var recording = false
    private var recordThread: Thread? = null
    private var audioRecord: android.media.AudioRecord? = null

    fun isRunning(): Boolean = recording

    @android.annotation.SuppressLint("MissingPermission")
    fun start(
        onPcmChunkBase64: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        if (recording) return
        val sampleRate = 16000
        val channel = android.media.AudioFormat.CHANNEL_IN_MONO
        val encoding = android.media.AudioFormat.ENCODING_PCM_16BIT
        val minBuf = android.media.AudioRecord.getMinBufferSize(sampleRate, channel, encoding)
            .coerceAtLeast(3200)
        val bufferSize = minBuf * 2

        val recorder = try {
            android.media.AudioRecord(
                android.media.MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                sampleRate,
                channel,
                encoding,
                bufferSize
            )
        } catch (e: Exception) {
            onError("Microphone initialization failed: ${e.message ?: "unknown error"}")
            return
        }

        if (recorder.state != android.media.AudioRecord.STATE_INITIALIZED) {
            try { recorder.release() } catch (_: Exception) {}
            onError("Microphone could not initialize for live voice call.")
            return
        }

        audioRecord = recorder
        recording = true
        try {
            recorder.startRecording()
        } catch (e: Exception) {
            recording = false
            try { recorder.release() } catch (_: Exception) {}
            audioRecord = null
            onError("Microphone failed to start: ${e.message ?: "permission denied"}")
            return
        }

        recordThread = Thread({
            val chunk = ByteArray(3200) // ~100ms of 16kHz mono PCM16
            try {
                while (recording) {
                    val read = recorder.read(chunk, 0, chunk.size)
                    if (read > 0) {
                        val b64 = android.util.Base64.encodeToString(
                            chunk,
                            0,
                            read,
                            android.util.Base64.NO_WRAP
                        )
                        onPcmChunkBase64(b64)
                    } else if (read < 0) {
                        break
                    }
                }
            } catch (e: Exception) {
                if (recording) {
                    onError("Live mic stream interrupted: ${e.message ?: "error"}")
                }
            } finally {
                try {
                    if (recorder.recordingState == android.media.AudioRecord.RECORDSTATE_RECORDING) {
                        recorder.stop()
                    }
                } catch (_: Exception) {}
                try { recorder.release() } catch (_: Exception) {}
                if (audioRecord === recorder) audioRecord = null
                recording = false
            }
        }, "RaniLiveMicPcm").apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        recording = false
        val t = recordThread
        recordThread = null
        try {
            audioRecord?.stop()
        } catch (_: Exception) {}
        try {
            t?.join(400)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }
}

