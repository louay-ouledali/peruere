package app.pocket

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.GeneralSecurityException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.UnrecoverableKeyException
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val STORE = "AndroidKeyStore"
private fun store(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

/** The two keys in Android's key store. They can't be taken out, not even by this app. `confirm` shows the question for the finger and gives the signature back, ready for one use. */
class StoredKeys(private val confirm: (Signature) -> Signature) : Keys {
    override fun make() {
        drop()
        make(PHONE) {}
        // Works only right after a finger or the screen lock, for one signature.
        make(OWNER) {
            setUserAuthenticationRequired(true); setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
            // On Android 12 to 14 this setting can make a good key unusable, so Google wants it from 15 on. The finger is asked every time either way.
            if (Build.VERSION.SDK_INT >= 35) setUnlockedDeviceRequired(true)
        }
    }
    private fun make(name: String, more: KeyGenParameterSpec.Builder.() -> Unit) {
        val spec = KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).apply(more).build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE).apply { initialize(spec) }.generateKeyPair()
    }
    private fun public(name: String): String = (store().getCertificate(name) ?: throw UnrecoverableKeyException("The key of this phone is gone.")).publicKey.encoded.base64()
    private fun ready(name: String): Signature = Signature.getInstance("SHA256withECDSA").apply { initSign(store().getKey(name, null) as PrivateKey? ?: throw UnrecoverableKeyException("The key of this phone is gone.")) }

    override fun phone(): String = public(PHONE)
    override fun owner(): String = public(OWNER)
    override fun sign(text: String): String = ready(PHONE).run { update(text.toByteArray()); sign().base64() }
    override fun signAsOwner(text: String): String = confirm(ownerReady()).run { update(text.toByteArray()); sign().base64() }
    /** Not usable until the finger was shown. */
    fun ownerReady(): Signature = ready(OWNER)
    override fun drop() { val s = store(); for (name in listOf(PHONE, OWNER)) if (s.containsAlias(name)) s.deleteEntry(name) }

    private companion object { const val PHONE = "phone"; const val OWNER = "owner" }
}

/** Seals the key of the vault with one that never leaves the key store. */
class StoredSeal : Seal {
    private fun key(): SecretKey? = store().getKey(NAME, null) as SecretKey?
    override fun close(data: ByteArray): ByteArray {
        val k = key() ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply {
            init(KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
        return Cipher.getInstance(CIPHER).run { init(Cipher.ENCRYPT_MODE, k); iv + doFinal(data) }
    }
    override fun open(data: ByteArray): ByteArray {
        val k = key() ?: throw UnrecoverableKeyException("The key of the vault is gone.")
        if (data.size < 28) throw GeneralSecurityException("Too short.")
        return Cipher.getInstance(CIPHER).run { init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, data, 0, 12)); doFinal(data, 12, data.size - 12) }
    }
    override fun drop() { val s = store(); if (s.containsAlias(NAME)) s.deleteEntry(NAME) }

    private companion object { const val NAME = "vault"; const val CIPHER = "AES/GCM/NoPadding" }
}
