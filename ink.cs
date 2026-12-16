using System;
using System.Runtime.InteropServices;

// This process owns one temporary desktop effect. EOF also covers parent crashes.
static class Ink {
    [DllImport("Magnification.dll")] static extern bool MagInitialize();
    [DllImport("Magnification.dll")] static extern bool MagUninitialize();
    [DllImport("Magnification.dll")] static extern bool MagGetFullscreenColorEffect([Out] float[] matrix);
    [DllImport("Magnification.dll")] static extern bool MagSetFullscreenColorEffect([In] float[] matrix);

    static bool Matches(float[] expected) {
        float[] current = new float[25];
        if (!MagGetFullscreenColorEffect(current)) return false;
        for (int i = 0; i < 25; i++)
            if (Math.Abs(current[i] - expected[i]) > .0001f) return false;
        return true;
    }

    static int Main() {
        float[] original = new float[25];
        float[] ink = {
            .299f, .299f, .299f, 0, 0,
            .587f, .587f, .587f, 0, 0,
            .114f, .114f, .114f, 0, 0,
            0, 0, 0, 1, 0,
            0, 0, 0, 0, 1
        };
        if (!MagInitialize()) return 1;
        bool changed = false;
        bool restored = true;
        try {
            if (!MagGetFullscreenColorEffect(original)) return 2;
            changed = MagSetFullscreenColorEffect(ink);
            if (!changed || !Matches(ink)) return 3;
            Console.WriteLine("ready");
            Console.ReadLine();
        } finally {
            // Leave a subsequent change made by another application intact.
            if (changed && Matches(ink))
                restored = MagSetFullscreenColorEffect(original) && Matches(original);
            MagUninitialize();
        }
        return restored ? 0 : 4;
    }
}
