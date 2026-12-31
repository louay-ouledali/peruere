import java.util.Properties

plugins { id("com.android.application") }

/** Name and id come from the one place that holds them. */
val brand = rootDir.resolve("../shared/src/brand.ts").readText()
fun brand(key: String): String = Regex("$key: '([^']+)'").find(brand)?.groupValues?.get(1) ?: error("brand.ts has no $key")

/** The folder with the signing key, given with -PkeyFolder=... It is never part of the repository. */
val signing = (findProperty("keyFolder") as String?)?.let { f -> Properties().apply { File(f, "key.properties").inputStream().use { load(it) } } to File(f) }

android {
    namespace = "app.pocket"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    buildToolsVersion = "37.0.0"
    defaultConfig {
        applicationId = brand("androidId")
        minSdk = 30
        targetSdk = 37
        versionCode = 14
        versionName = "0.1.13"
        resValue("string", "app_name", brand("name"))
    }
    // Lint would be one more download. Turn this on once it is allowed.
    lint { checkReleaseBuilds = false }
    signingConfigs { signing?.let { (p, f) -> create("ours") { storeFile = File(f, p.getProperty("file")); storePassword = p.getProperty("password"); keyAlias = p.getProperty("alias"); keyPassword = p.getProperty("password") } } }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.findByName("ours") } }
    buildFeatures { resValues = true }
    // The built screens. `npm run build -w packages/android` makes them.
    sourceSets["main"].assets.directories.add("../web/out")
    dependenciesInfo { includeInApk = false }
    packaging { resources.excludes += listOf("META-INF/*.version", "DebugProbesKt.bin", "kotlin-tooling-metadata.json") }
    testOptions.unitTests.all { it.workingDir = rootDir.resolve("../.."); it.maxHeapSize = "512m"; it.maxParallelForks = 3 }
    testOptions.unitTests.isReturnDefaultValues = true
}
val screens = tasks.register("screens") { val page = rootDir.resolve("web/out/www/index.html"); doLast { if (!page.exists()) throw GradleException("The screens are missing. Run: npm run build -w packages/android") } }
tasks.matching { it.name.matches(Regex("merge(Debug|Release)Assets")) }.configureEach { dependsOn(screens) }

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.biometric:biometric:1.4.0")
    implementation("androidx.activity:activity:1.13.1")
    implementation("androidx.fragment:fragment:1.9.2")
    implementation("androidx.core:core:1.20.0")
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-lifecycle:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    implementation("com.google.zxing:core:3.6.0")
    implementation("com.squareup.okhttp3:okhttp-android:5.5.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213")
}
