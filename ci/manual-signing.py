#!/usr/bin/env python3
"""CI only: switch the App and VaakLiveActivity Release configs to manual App Store signing."""
import re, sys
p = "ios/App/App.xcodeproj/project.pbxproj"
s = open(p).read()
targets = {"io.voxarc.vaak": "Vaak App Store", "io.voxarc.vaak.liveactivity": "Vaak LiveActivity App Store"}
def fix(m):
    block = m.group(0)
    if "name = Release;" not in block:
        return block
    bid = re.search(r"PRODUCT_BUNDLE_IDENTIFIER = ([\w.]+);", block)
    if not bid or bid.group(1) not in targets:
        return block
    prof = targets[bid.group(1)]
    block = block.replace("CODE_SIGN_STYLE = Automatic;",
        'CODE_SIGN_STYLE = Manual;\n\t\t\t\tDEVELOPMENT_TEAM = AUG8R47M63;\n\t\t\t\tCODE_SIGN_IDENTITY = "Apple Distribution";\n'
        f'\t\t\t\t"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "Apple Distribution";\n\t\t\t\tPROVISIONING_PROFILE_SPECIFIER = "{prof}";')
    fix.n += 1
    return block
fix.n = 0
s = re.sub(r"\{\n\t\t\tisa = XCBuildConfiguration;.*?\n\t\t\};", fix, s, flags=re.S)
if fix.n != 2:
    sys.exit(f"expected 2 Release configs, patched {fix.n}")
open(p, "w").write(s)
print("patched", fix.n)
