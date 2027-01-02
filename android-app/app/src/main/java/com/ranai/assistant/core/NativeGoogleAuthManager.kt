package com.ranai.assistant.core

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.gms.tasks.Task
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.ranai.assistant.BuildConfig
import com.ranai.assistant.data.RaniApiClient
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class NativeGoogleSignInResult(
    val sessionToken: String,
    val email: String,
    val name: String,
    val firebaseUid: String,
    val isReturning: Boolean
)

/**
 * Native Google Sign-In using Android Credential Manager -> Firebase signInWithCredential
 * -> Big Rani Railway backend verification (`POST /api/auth/firebase`).
 *
 * Does NOT use browser redirects (`signInWithRedirect`) or storage-partitioned WebViews.
 */
object NativeGoogleAuthManager {

    private fun ensureFirebaseApp(context: Context): FirebaseApp {
        val appContext = context.applicationContext
        val existing = FirebaseApp.getApps(appContext).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }
        if (existing != null) return existing

        val options = FirebaseOptions.Builder()
            .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
            .setApplicationId(BuildConfig.FIREBASE_APP_ID)
            .setApiKey(BuildConfig.FIREBASE_API_KEY)
            .setStorageBucket(BuildConfig.FIREBASE_STORAGE_BUCKET)
            .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
            .build()

        return FirebaseApp.initializeApp(appContext, options)
    }

    private fun findActivity(context: Context): Activity? {
        var current: Context? = context
        while (current is ContextWrapper) {
            if (current is Activity) return current
            current = current.baseContext
        }
        return null
    }

    private suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { cont ->
        addOnSuccessListener { result ->
            if (cont.isActive) cont.resume(result)
        }
        addOnFailureListener { error ->
            if (cont.isActive) cont.resumeWithException(error)
        }
        addOnCanceledListener {
            if (cont.isActive) cont.cancel()
        }
    }

    suspend fun signInWithGoogle(
        context: Context,
        apiClient: RaniApiClient,
        securityManager: SecurityManager
    ): NativeGoogleSignInResult {
        val activity = findActivity(context)
            ?: throw IllegalStateException("Google Sign-In requires an active Android screen.")

        val webClientId = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
        if (webClientId.isBlank()) {
            throw IllegalStateException("GOOGLE_WEB_CLIENT_ID is not configured in this APK build.")
        }

        val credentialManager = CredentialManager.create(activity)
        val googleIdOption = GetGoogleIdOption.Builder()
            .setServerClientId(webClientId)
            .setFilterByAuthorizedAccounts(false)
            .setAutoSelectEnabled(false)
            .build()

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build()

        val credentialResponse = try {
            credentialManager.getCredential(
                request = request,
                context = activity
            )
        } catch (_: GetCredentialCancellationException) {
            throw IllegalStateException("Google Sign-In cancelled by user.")
        } catch (e: NoCredentialException) {
            throw IllegalStateException(
                "No Google account credential available. Check that a Google account is signed in on this phone and SHA-1/SHA-256 are added in Firebase Console. (${e.message ?: "NoCredentialException"})"
            )
        } catch (e: GetCredentialException) {
            throw IllegalStateException(
                "Google Sign-In failed (${e.type}): ${e.errorMessage ?: e.message ?: "Unknown Credential Manager error"}"
            )
        }

        val credential = credentialResponse.credential
        if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            throw IllegalStateException("Unexpected credential type returned by Android Credential Manager.")
        }

        val googleCredential = try {
            GoogleIdTokenCredential.createFrom(credential.data)
        } catch (e: GoogleIdTokenParsingException) {
            throw IllegalStateException("Failed to parse Google ID token: ${e.message}")
        }

        val googleIdToken = googleCredential.idToken
        if (googleIdToken.isBlank()) {
            throw IllegalStateException("Google returned an empty ID token.")
        }

        // Exchange Google ID token directly with native Firebase Auth (NO browser redirect)
        val firebaseApp = ensureFirebaseApp(activity)
        val firebaseAuth = FirebaseAuth.getInstance(firebaseApp)
        val firebaseCredential = GoogleAuthProvider.getCredential(googleIdToken, null)
        val authResult = firebaseAuth.signInWithCredential(firebaseCredential).awaitResult()
        val firebaseUser = authResult.user
            ?: throw IllegalStateException("Firebase Auth succeeded but returned no user record.")

        val firebaseIdToken = firebaseUser.getIdToken(false).awaitResult().token
            ?: throw IllegalStateException("Failed to obtain Firebase ID token after Google Sign-In.")

        // Verify the Firebase ID token on Big Rani (Railway / active backend) and receive session token
        val backendResponse = apiClient.postJson(
            "/api/auth/firebase",
            JSONObject()
                .put("idToken", firebaseIdToken)
                .put("deviceLabel", "RANI Android Native v${BuildConfig.VERSION_NAME} (Credential Manager)")
        )

        val sessionToken = backendResponse.optString("token").trim()
        if (sessionToken.isBlank()) {
            throw IllegalStateException("Big Rani did not return a valid session token.")
        }

        val userObj = backendResponse.optJSONObject("user")
        val userEmail = userObj?.optString("email")?.takeIf { it.isNotBlank() }
            ?: firebaseUser.email
            ?: googleCredential.id
        val userName = userObj?.optString("name")?.takeIf { it.isNotBlank() }
            ?: firebaseUser.displayName
            ?: googleCredential.displayName
            ?: userEmail.substringBefore("@")
        val isReturning = backendResponse.optBoolean("isReturning", false)

        securityManager.saveSessionToken(sessionToken)
        securityManager.saveUserProfile(userName, userEmail)

        return NativeGoogleSignInResult(
            sessionToken = sessionToken,
            email = userEmail,
            name = userName,
            firebaseUid = firebaseUser.uid,
            isReturning = isReturning
        )
    }

    suspend fun signOut(context: Context) {
        runCatching {
            val firebaseApp = ensureFirebaseApp(context)
            FirebaseAuth.getInstance(firebaseApp).signOut()
        }
        runCatching {
            CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
        }
    }
}
