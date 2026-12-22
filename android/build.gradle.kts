plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}

// Qurilish fayllari repo (OneDrive) ichida emas, boshqa joyda turishi mumkin: -Pmk.buildRoot=D:/android-dev/build
providers.gradleProperty("mk.buildRoot").orNull?.let { root ->
    allprojects { layout.buildDirectory.set(file("$root/${project.name}")) }
}
