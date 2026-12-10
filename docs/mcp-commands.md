# أوامر خادم MCP في Photocraft

> مولَّد آليًا من `photocraft-cli mcp` (وضع headless) عبر `tools/list` و`command_list` — لا تعدّله يدويًا.
> أعد توليده: `cd tools/editor-agent && npm run commands`. الإصدار: `d7df9d8` · 788 أمرًا في السجل · 20 أداة MCP.

**عمود «MCP»:** ✅ يعمل · ⛔ مرفوض في الأتمتة لأنه يقرأ/يكتب مسارات خارج الجذور المصرّح بها
(`crates/automation/src/workspace.rs`) · ⚠️ يعمل بدون معامل المسار المذكور.

**كيف يُنفَّذ أمر:** `command_run {id, params}` أو عدة أوامر في `command_batch {steps:[{id, params}]}`.

## المحتويات

- [أدوات MCP](#أدوات-mcp)
- [Document — المستند](#document)
- [Layer — الطبقات](#layer)
- [Text — النص](#text)
- [Font — الخطوط](#font)
- [Image — الصورة](#image)
- [Shape & SVG — الأشكال المتجهة](#shape)
- [Export — التصدير](#export)

## أدوات MCP

| الأداة | المعاملات | الوصف |
|---|---|---|
| `command_batch` | `steps`, `stop_on_error` | Run several engine commands in one call (fewer round trips). Returns {completed, failed, results:[{ok, result\|error}]}; stops at the first error unless stop_on_error is false. |
| `command_list` | `enabled_only`, `filter` | List engine commands: id, label, menu path, shortcut, parameter doc, enabled now. |
| `command_run` | `id`, `params`, `wait` | Run an engine command by id with JSON params (see command_list). Returns the command's JSON result. Long commands (filters, Content-Aware Fill/Scale, Photomerge, brush import) wait to finish unless `wait` is false: then they run as a background job and the result is {job: id} (see jobs_list, jobs_cancel). |
| `control_call` | `method`, `params` | Bridge mode: call any control-protocol method (docs/control-protocol.md) with raw params. |
| `doc_close` | `index` | Close a document (default: the active one) without saving. |
| `doc_export` | `format`, `index`, `path`, `quality` | Export the document to another format (same as doc_save with an explicit path/format). |
| `doc_inspect` | `index` | Document state as JSON: layer tree (top to bottom), history, selection, active layer. |
| `doc_new` | `background`, `depth`, `height`, `mode`, `name`, `width` | Create a new document (defaults: 1920x1080 RGB 8-bit white). |
| `doc_open` | `path` | Open an image or document file and make it active. Returns index, size and import warnings. |
| `doc_render_preview` | `index`, `max_side` | Render the flattened document and return it as a PNG image (bridge mode: window screenshot). |
| `doc_save` | `format`, `index`, `path`, `quality` | Save the document. `.pcraft` is the lossless native format (incremental); other extensions (psd, png, jpg, tif, webp, exr, …) export. Without `path` only a PSD, PSB or .pcraft document is written back to its own         file. Returns warnings about anything the format cannot hold. |
| `doc_select` | `index` | Make the document at `index` active. |
| `jobs_cancel` | `job` | Cancel a background job by id (or every running job when `job` is omitted). The document is left unchanged. |
| `jobs_list` | — | List background jobs: running ones with progress (0-1), message and elapsed time, then the last few that ended (state done\|failed\|cancelled with their result or error). Finished jobs are applied first. |
| `session_list` | — | List open documents (index, name, size, dirty) and the active index. |
| `ui_inspect` | — | Bridge mode: full UI state of the live app (tool, panels, views, dialogs, windows). For the menu tree, call `control_call` with method `ui.menu.list`. |
| `ui_menu_invoke` | `id` | Bridge mode: activate a menu item by id. |
| `ui_pointer` | `button`, `events`, `modifiers` | Bridge mode: send pointer events (document coordinates) to the active tool; with a Color Picker open they sample the image into it instead. |
| `ui_screenshot` | `index`, `max_side` | Bridge mode: screenshot of the live app window as PNG. |
| `ui_set` | `fields` | Bridge mode: change UI state (tool, panels, dock, zoom, center, fit, theme, brush settings; see `fields`). Unknown fields are an error. |

<a id="document"></a>
## Document — المستند (40)

إنشاء وفتح وإغلاق المستندات وفحصها. أدوات MCP `doc_*` هي الطريق للملفات (الأوامر `file.open/save` مرفوضة في الأتمتة).

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `document.activate` | Activate Document | — | `{"document":index}` | ✅ |
| `document.inspect` | Inspect Document | — | `{"document":index?}` | ✅ |
| `document.pixel` | Read Composite Pixel | — | `{"x":i32,"y":i32}` | ✅ |
| `file.automate.batch` | Batch… | File › Automate | `{"steps":[[commandId,params]\|{"command":id,"params":{}}…] (a recorded action),"input":folder\|[paths],"output":folder,"format":"same\|png\|jpg\|psd\|tiff\|…"="same","quality":0..12?} → {files, errors} (an input whose output name was already written in the run goes to errors)` | ⛔ |
| `file.automate.conditionalModeChange` | Conditional Mode Change… | File › Automate | `{"from":["rgb","grayscale","cmyk","lab","indexed","bitmap",…]\|"any"="any","to":"rgb\|grayscale\|cmyk\|lab"}` | ✅ |
| `file.automate.contactSheetII` | Contact Sheet II… | File › Automate | `{"input":folder\|[paths],"units":"inches\|cm\|mm\|pixels"="inches","width":8,"height":10,"resolution":ppi=300,"mode":"rgb\|gray\|cmyk\|lab"="rgb","depth":8\|16=8,"columns":5,"rows":6,"placeAcrossFirst":bool=true,"autoSpacing":bool=true,"horizontal":units?,"vertical":units?,"rotateForBestFit":bool=false,"caption":bool=true (file name as caption),"font":family?,"fontSize":pt=12,"flatten":bool=false} → {documents, pages, images}` | ⛔ |
| `file.automate.createDroplet` | Create Droplet… | File › Automate | `{"path":str (.pcdroplet),"steps":[[id,params]…] (the action),"name":str?,"output":folder?,"format":"same\|png\|jpg\|…"?,"quality":0..12?,"shim":bool=true on Unix (writes <name>.command calling `photocraft-cli droplet`)} → {path, shim}` | ⛔ |
| `file.automate.cropAndStraightenPhotos` | Crop and Straighten Photos | File › Automate | `{} → one new document per photo found on the scan` | ⛔ |
| `file.automate.fitImage` | Fit Image… | File › Automate | `{"width":px,"height":px,"dontEnlarge":bool=false,"resample":"bicubic\|bilinear\|nearest\|lanczos\|preserveDetails"="bicubic"}` | ✅ |
| `file.automate.lensCorrection` | Lens Correction… | File › Automate | `{"input":folder\|[files],"output":folder,"format":"same\|jpg\|png\|tif\|psd","quality":0..12?, …Filter › Lens Correction params ("profile" defaults to "auto")}` | ⛔ |
| `file.automate.mergeToHdrPro` | Merge to HDR Pro… | File › Automate | `{"paths":[str]\|folder,"useOpenDocuments":bool=false,"exposures":[ev]? (default EXIF, else estimated),"align":bool=true,"removeGhosts":bool=false,"ghostBase":int?,"mode":"32\|16\|8","method":"localAdaptation\|exposureGamma\|highlightCompression\|equalizeHistogram","radius":1..500=7,"strength":0.1..4=0.52,"gamma":0.1..2=1,"exposure":-5..5=0,"detail":-100..300=30,"shadow":-100..100=0,"highlight":-100..100=0,"vibrance":-100..100=0,"saturation":-100..100=20} → new document (32-bit linear, or tone-mapped 16/8-bit)` | ⛔ |
| `file.automate.photomerge` | Photomerge… | File › Automate | `{"paths":[str]\|folder,"useOpenDocuments":bool=false,"layout":"auto\|perspective\|cylindrical\|spherical\|collage\|reposition","blend":bool=true,"vignetteRemoval":bool=false,"geometricCorrection":bool=false,"contentAwareFill":bool=false,"focalLength":mm=0 (35 mm equivalent; 0 = EXIF or estimated)} → new document, one masked layer per image` | ⛔ |
| `file.automate.runDroplet` | Run Droplet | — | `{"droplet":path,"input":[files or folders],"output":folder? (default: droplet's, else <input folder>/droplet-output)} → {files, errors} (an input whose output name was already written in the run goes to errors)` | ⛔ |
| `file.close` | Close | File | `{"document":index?}` | ✅ |
| `file.closeAll` | Close All | File | `{}` | ✅ |
| `file.closeOthers` | Close Others | File | `{"document":index? (the one to keep; default active)}` | ✅ |
| `file.fileInfo` | File Info… | File | `{"title":str?,"author":str?,"authorTitle":str?,"description":str?,"keywords":[str]\|"a; b"?,"copyright":str?,"copyrightStatus":"unknown\|copyrighted\|publicDomain"?,"copyrightUrl":str?} (no keys: read)` | ✅ |
| `file.generate.imageAssets` | Image Assets | File › Generate | `{"on":bool? (default: toggle),"dir":folder? (default <document>-assets next to the file)} → {enabled, files, errors}; layers named like "foo.png", "200% foo@2x.png", "48x48 icons/a.png8", "photo.jpg80%" are exported, now and after each save` | ⛔ |
| `file.import.notes` | Notes… | File › Import | `{"path":".psd\|.psb\|.pcraft with notes"}` | ⛔ |
| `file.import.variableDataSets` | Variable Data Sets… | File › Import | `{path, delimiter?} → {imported}: CSV header = variable names, each row a data set (first column may be the data-set name)` | ⛔ |
| `file.import.videoFramesToLayers` | Video Frames to Layers… | File › Import | `{} → {}` | ⛔ |
| `file.import.wiaSupport` | WIA Support… | File › Import | `{} → {available, devices, note}: acquire from a scanner/camera (Windows only)` | ⛔ |
| `file.new` | New… | File | `{"width":u32=1920,"height":u32=1080,"mode":"rgb\|gray\|cmyk\|lab"="rgb","depth":8\|16\|32=8,"background":"white\|black\|backgroundColor\|transparent\|#rrggbb"="white","resolution":ppi=72,"name":str}` | ✅ |
| `file.newFromClipboard` | New from Clipboard | File | `{} (a new document the size of the clipboard image, holding it as one layer)` | ✅ |
| `file.openAs` | Open As… | File | `{"path":str,"as":"psd\|png\|jpg\|tiff\|…"? (decode as this format)}` | ⛔ |
| `file.package` | Package… | File | `{"dir":folder,"format":"pcraft\|psd\|psb"="pcraft"} → {folder, document, links, missing} (copies the document and its linked files into <dir>/<name>/, relinked to Links/)` | ⛔ |
| `file.placeEmbedded` | Place Embedded… | File | `{"path":str,"scale":%? (default: fit when larger than the canvas),"fit":bool=true,"center":[x,y]?}` | ⛔ |
| `file.placeLinked` | Place Linked… | File | `{"path":str,"scale":%?,"fit":bool=true,"center":[x,y]?}` | ⛔ |
| `file.print` | Print… | File | `{"printer":name? (default printer),"copies":1..999=1,"paper":"letter\|legal\|tabloid\|a3\|a4\|a5\|4x6\|5x7"\|[w,h] pt="letter","orientation":"portrait\|landscape"="portrait","center":bool=true,"top":in?,"left":in?,"scale":%=100,"scaleToFit":bool=false,"colorHandling":"printerManages\|photocraftManages\|noColorManagement"="printerManages","printerProfile":profile? (photocraftManages),"intent":"perceptual\|relative\|saturation\|absolute"="relative","bpc":bool=true,"cornerCropMarks":bool,"centerCropMarks":bool,"registrationMarks":bool,"description":bool,"labels":bool,"output":pdf path? (print to PDF; then "send" defaults to false),"send":bool?,"dryRun":bool=false (render the PDF, report the lp command, don't spool)} → {pdf, imageRect, command, sent}` | ⛔ |
| `file.printOneCopy` | Print One Copy | File | `{} (the last Print settings, one copy; any Print key overrides)` | ⛔ |
| `file.revert` | Revert | File | `{} (reloads the saved file as one undoable step)` | ⛔ |
| `file.saveACopy` | Save a Copy… | File | `{"path":str (format from the extension),"quality":0..12? (JPEG),"layers":bool=true}` | ⛔ |
| `file.scripts.browse` | Browse… | File › Scripts | `{"path":script file \| "script":text \| "steps":[[id,params]…]} (JSON action, or one `command.id {json}` per line) → {steps, ok, results}` | ⛔ |
| `file.scripts.deleteAllEmptyLayers` | Delete All Empty Layers | File › Scripts | `{}` | ✅ |
| `file.scripts.flattenAllLayerEffects` | Flatten All Layer Effects | File › Scripts | `{}` | ✅ |
| `file.scripts.flattenAllMasks` | Flatten All Masks | File › Scripts | `{} (pixel layers; masks on other layer kinds are left)` | ✅ |
| `file.scripts.imageProcessor` | Image Processor… | File › Scripts | `{"input":folder\|[paths],"output":folder,"format":"jpg\|png\|psd\|tiff\|…"="jpg","quality":0..12=8,"width":px?,"height":px? (fit, never enlarge),"convertToSrgb":bool=false} → {files, errors} (an input whose output name was already written in the run goes to errors)` | ⛔ |
| `file.scripts.loadFilesIntoStack` | Load Files into Stack… | File › Scripts | `{"paths":[str]\|folder,"createSmartObject":bool=false} → new document with one layer per file (inside one smart object with createSmartObject)` | ⛔ |
| `file.scripts.scriptEventsManager` | Script Events Manager… | File › Scripts | `{"enabled":bool?,"add":{"event":"startApplication\|newDocument\|openDocument\|saveDocument\|closeDocument\|print\|export\|everything","script":path?\|"steps":[…]?,"name":str?}?,"remove":index?,"removeAll":bool?} → {enabled, bindings, events}` | ⛔ |
| `file.scripts.statistics` | Statistics… | File › Scripts | `{"mode":"mean\|median\|maximum\|minimum\|range\|summation\|variance\|standardDeviation\|skewness\|kurtosis\|entropy"="median","input":folder\|[paths],"align":bool=false (Auto-Align first)} → new document with one stack-mode smart object` | ⛔ |

<a id="layer"></a>
## Layer — الطبقات (191)

كل أوامر `layer.*`.

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `layer.addAboveToSelection` | Add Layer Above to Selection | — | `{} (follows the Layers panel's rows; collapsed groups are one row)` | ✅ |
| `layer.addBelowToSelection` | Add Layer Below to Selection | — | `{} (follows the Layers panel's rows; collapsed groups are one row)` | ✅ |
| `layer.align.bottomEdges` | Bottom Edges | Layer › Align | `{"to":"auto\|layers\|selection\|canvas"="auto"} (auto: the selection bounds with one layer and an active selection, else the selected layers' bounds)` | ✅ |
| `layer.align.horizontalCenters` | Horizontal Centers | Layer › Align | `{"to":"auto\|layers\|selection\|canvas"="auto"} (auto: the selection bounds with one layer and an active selection, else the selected layers' bounds)` | ✅ |
| `layer.align.leftEdges` | Left Edges | Layer › Align | `{"to":"auto\|layers\|selection\|canvas"="auto"} (auto: the selection bounds with one layer and an active selection, else the selected layers' bounds)` | ✅ |
| `layer.align.rightEdges` | Right Edges | Layer › Align | `{"to":"auto\|layers\|selection\|canvas"="auto"} (auto: the selection bounds with one layer and an active selection, else the selected layers' bounds)` | ✅ |
| `layer.align.topEdges` | Top Edges | Layer › Align | `{"to":"auto\|layers\|selection\|canvas"="auto"} (auto: the selection bounds with one layer and an active selection, else the selected layers' bounds)` | ✅ |
| `layer.align.verticalCenters` | Vertical Centers | Layer › Align | `{"to":"auto\|layers\|selection\|canvas"="auto"} (auto: the selection bounds with one layer and an active selection, else the selected layers' bounds)` | ✅ |
| `layer.arrange.bringForward` | Bring Forward | Layer › Arrange | `{"layer":id?}` | ✅ |
| `layer.arrange.bringToFront` | Bring to Front | Layer › Arrange | `{"layer":id?}` | ✅ |
| `layer.arrange.reverse` | Reverse | Layer › Arrange | `{}` | ✅ |
| `layer.arrange.sendBackward` | Send Backward | Layer › Arrange | `{"layer":id?}` | ✅ |
| `layer.arrange.sendToBack` | Send to Back | Layer › Arrange | `{"layer":id?}` | ✅ |
| `layer.artboard.set` | Edit Artboard | — | `{"layer":id? (default: the active artboard),"x","y","width","height"?\|"rect":[x,y,w,h]?,"preset":str?,"background":"white\|black\|transparent\|custom"?,"color":…?,"name":str?,"moveContents":bool=true} → {layer, rect}` | ✅ |
| `layer.combineShapes.excludeOverlappingShapes` | Exclude Overlapping Shapes | — | `{"layer":id?,"subpath":index?}` | ✅ |
| `layer.combineShapes.intersectShapeAreas` | Intersect Shape Areas | — | `{"layer":id?,"subpath":index?}` | ✅ |
| `layer.combineShapes.mergeShapeComponents` | Merge Shape Components | — | `{"layer":id?,"tolerance":px=0.1} (bakes the path operations into plain combined outlines, traced from the exact coverage)` | ✅ |
| `layer.combineShapes.subtractFrontShape` | Subtract Front Shape | — | `{"layer":id?,"subpath":index?}` | ✅ |
| `layer.combineShapes.unite` | Unite Shapes | — | `{"layer":id?,"subpath":index? (default all but the first)}` | ✅ |
| `layer.createClippingMask` | Create Clipping Mask | Layer | `{"layer":id?}` | ✅ |
| `layer.delete` | Delete Layer | Layer › Delete | `{"layer":id?} (no layer: every selected layer)` | ✅ |
| `layer.delete.hiddenLayers` | Hidden Layers | Layer › Delete | `{}` | ✅ |
| `layer.distribute.bottomEdges` | Bottom Edges | Layer › Distribute | `{}` | ✅ |
| `layer.distribute.horizontalCenters` | Horizontal Centers | Layer › Distribute | `{}` | ✅ |
| `layer.distribute.horizontally` | Horizontally | Layer › Distribute | `{} (equal horizontal gaps)` | ✅ |
| `layer.distribute.leftEdges` | Left Edges | Layer › Distribute | `{}` | ✅ |
| `layer.distribute.rightEdges` | Right Edges | Layer › Distribute | `{}` | ✅ |
| `layer.distribute.topEdges` | Top Edges | Layer › Distribute | `{}` | ✅ |
| `layer.distribute.verticalCenters` | Vertical Centers | Layer › Distribute | `{}` | ✅ |
| `layer.distribute.vertically` | Vertically | Layer › Distribute | `{} (equal vertical gaps)` | ✅ |
| `layer.duplicate` | Duplicate Layer… | Layer | `{"layer":id?} (no layer: every selected layer)` | ✅ |
| `layer.exportAs` | Export As… | Layer | `{"layer":id?,"path":text,"scale":1..1000=100} (format from the path's extension)` | ⚠️ بلا `path` |
| `layer.flattenImage` | Flatten Image | Layer | `{}` | ✅ |
| `layer.groupLayers` | Group Layers | Layer | `{"layer":id?,"name":str?} (no layer: every selected layer)` | ✅ |
| `layer.hideLayers` | Hide Layers | Layer | `{"layer":id?}` | ✅ |
| `layer.layerContentOptions` | Layer Content Options… | Layer | `{}` | ✅ |
| `layer.layerMask.apply` | Apply | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerMask.delete` | Delete | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerMask.enabled` | Disable Layer Mask | Layer › Layer Mask | `{"layer":id?,"enabled":bool? (default: toggle)}` | ✅ |
| `layer.layerMask.fromTransparency` | From Transparency | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerMask.hideAll` | Hide All | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerMask.hideSelection` | Hide Selection | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerMask.linked` | Unlink Layer Mask | Layer › Layer Mask | `{"layer":id?,"linked":bool? (default: toggle)}` | ✅ |
| `layer.layerMask.revealAll` | Reveal All | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerMask.revealSelection` | Reveal Selection | Layer › Layer Mask | `{"layer":id?}` | ✅ |
| `layer.layerStyle.bevelEmboss` | Bevel & Emboss… | Layer › Layer Style | `{"style":"inner\|outer\|emboss\|pillow\|stroke","technique":"smooth\|chiselHard\|chiselSoft","contour":bool,"contourRange":1..100=50,"texture":pattern id\|name?,"textureScale":1..1000=100,"textureDepth":-1000..1000=100,"textureInvert":bool,"textureLink":bool=true,"depth":1..1000=100,"direction":"up\|down","size":px=5,"soften":px,"angle":deg,"altitude":deg,"add":bool}` | ✅ |
| `layer.layerStyle.blendingOptions` | Blending Options… | Layer › Layer Style | `{"layer":id?,"blend":"normal\|multiply\|…"?,"opacity":0..100?,"fillOpacity":0..100?,"blendIf":{"channel":"gray\|red\|green\|blue\|cyan\|…"\|index="gray","thisLayer":[black,white]\|[blackLo,blackHi,whiteLo,whiteHi]?,"underlying":[…]?}\|[{…},…]\|null?} (Blend If values 0..255; split points fade; null resets)` | ✅ |
| `layer.layerStyle.clear` | Clear Layer Style | Layer › Layer Style | `{"layer":id}` | ✅ |
| `layer.layerStyle.colorOverlay` | Color Overlay… | Layer › Layer Style | `{"color":"#rrggbb","opacity":0..100=100,"blend":str,"add":bool}` | ✅ |
| `layer.layerStyle.copyLayerStyle` | Copy Layer Style | Layer › Layer Style | `{"layer":id?}` | ✅ |
| `layer.layerStyle.createLayer` | Create Layer | Layer › Layer Style | `{"layer":id?}` | ✅ |
| `layer.layerStyle.dropShadow` | Drop Shadow… | Layer › Layer Style | `{"color":"#rrggbb","opacity":0..100=75,"blend":str="multiply","angle":deg=120,"useGlobalLight":bool,"distance":px=5,"spread":0..100,"size":px=5,"knocksOut":bool,"add":bool,"layer":id}` | ✅ |
| `layer.layerStyle.globalLight` | Global Light… | Layer › Layer Style | `{"angle":-180..180=120,"altitude":0..90=30}` | ✅ |
| `layer.layerStyle.gradientOverlay` | Gradient Overlay… | Layer › Layer Style | `{"from":"#rrggbb","to":"#rrggbb","style":"linear\|radial\|angle\|reflected\|diamond","angle":deg=90,"scale":10..150=100,"reverse":bool,"opacity":0..100,"blend":str,"add":bool}` | ✅ |
| `layer.layerStyle.hideAllEffects` | Hide All Effects | Layer › Layer Style | `{}` | ✅ |
| `layer.layerStyle.innerGlow` | Inner Glow… | Layer › Layer Style | `{"color":"#rrggbb","opacity":0..100=75,"blend":str="screen","technique":"softer\|precise","source":"edge\|center","choke":0..100,"size":px,"add":bool}` | ✅ |
| `layer.layerStyle.innerShadow` | Inner Shadow… | Layer › Layer Style | `{"color":"#rrggbb","opacity":0..100=75,"blend":str,"angle":deg,"distance":px,"choke":0..100,"size":px,"add":bool}` | ✅ |
| `layer.layerStyle.outerGlow` | Outer Glow… | Layer › Layer Style | `{"color":"#rrggbb","opacity":0..100=75,"blend":str="screen","technique":"softer\|precise","spread":0..100,"size":px,"range":0..100,"add":bool}` | ✅ |
| `layer.layerStyle.pasteLayerStyle` | Paste Layer Style | Layer › Layer Style | `{"layer":id?}` | ✅ |
| `layer.layerStyle.patternOverlay` | Pattern Overlay… | Layer › Layer Style | `{"pattern":id\|name?=first library pattern,"opacity":0..100=100,"blend":str,"scale":1..1000=100,"angle":deg=0,"link":bool=true,"phaseX":px,"phaseY":px,"add":bool}` | ✅ |
| `layer.layerStyle.satin` | Satin… | Layer › Layer Style | `{"color":"#rrggbb","opacity":0..100=50,"blend":str,"angle":deg,"distance":px,"size":px,"invert":bool,"add":bool}` | ✅ |
| `layer.layerStyle.scaleEffects` | Scale Effects… | Layer › Layer Style | `{"scale":1..1000=100}` | ✅ |
| `layer.layerStyle.showAllEffects` | Show All Effects | — | `{}` | ✅ |
| `layer.layerStyle.stroke` | Stroke… | Layer › Layer Style | `{"size":px=3,"position":"outside\|inside\|center","color":"#rrggbb","from":"#rrggbb","to":"#rrggbb","style":str,"angle":deg,"opacity":0..100,"blend":str,"add":bool}` | ✅ |
| `layer.linkLayers` | Link Layers | Layer | `{} (toggles: unlinks when the selection is already one link group)` | ✅ |
| `layer.lockLayers` | Lock Layers… | Layer | `{"transparency":bool?,"pixels":bool?,"position":bool?,"artboard":bool?,"all":bool?} (none given: toggle lock all)` | ✅ |
| `layer.maskAllObjects` | Mask All Objects | Layer | `{"layer":id?}` | ✅ |
| `layer.matting.colorDecontaminate` | Color Decontaminate… | Layer › Matting | `{"amount":0..100=100,"radius":1..100=4}` | ✅ |
| `layer.matting.defringe` | Defringe… | Layer › Matting | `{"width":1..200=1}` | ✅ |
| `layer.matting.removeBlackMatte` | Remove Black Matte | Layer › Matting | `{}` | ✅ |
| `layer.matting.removeWhiteMatte` | Remove White Matte | Layer › Matting | `{}` | ✅ |
| `layer.mergeDown` | Merge Down | Layer | `{"layer":id?}` | ✅ |
| `layer.mergeLayers` | Merge Layers | Layer | `{} (one layer selected: Merge Down)` | ✅ |
| `layer.mergeVisible` | Merge Visible | Layer | `{}` | ✅ |
| `layer.moveTo` | Reorder Layer | — | `{"layer":id?,"target":id,"position":"above\|below\|into"="above"}` | ✅ |
| `layer.new.artboard` | Artboard… | Layer › New | `{"rect":[x,y,w,h]? \| "x","y","width","height"? (default: canvas size, right of the last board),"preset":"iPhone 14\|Web 1920\|A4\|…"?,"name":str?,"background":"white\|black\|transparent\|custom"="white","color":[r,g,b]\|"#rrggbb"? (custom)} → {layer, rect}` | ✅ |
| `layer.new.artboardFromGroup` | Artboard from Group… | Layer › New | `{"layer":id? (a top-level group; default active),"background":…?} → {layer, rect}` | ✅ |
| `layer.new.artboardFromLayers` | Artboard from Layers… | Layer › New | `{"name":str?,"background":…?} (the selected layers) → {layer, rect}` | ✅ |
| `layer.new.frameFromLayers` | Frame from Layers | Layer › New | `{"name":str?} → {layer, frame:[x,y,w,h]}: groups the selected layers and clips them to a frame rect` | ✅ |
| `layer.new.group` | Group… | Layer › New | `{"name":str?}` | ✅ |
| `layer.new.groupFromLayers` | Group from Layers… | Layer › New | `{"name":str?}` | ✅ |
| `layer.new.layer` | Layer… | Layer › New | `{"name":str?}` | ✅ |
| `layer.new.layerFromBackground` | Layer From Background… | Layer › New | `{}` | ✅ |
| `layer.new.layerViaCopy` | Layer via Copy | Layer › New | `{}` | ✅ |
| `layer.new.layerViaCut` | Layer via Cut | Layer › New | `{}` | ✅ |
| `layer.newAdjustmentLayer.blackWhite` | Black & White… | Layer › New Adjustment Layer | `{"reds":-200..300=40,"yellows":-200..300=60,"greens":-200..300=40,"cyans":-200..300=60,"blues":-200..300=20,"magentas":-200..300=80,"tint":bool=false,"tintColor":"#rrggbb"}` | ✅ |
| `layer.newAdjustmentLayer.brightnessContrast` | Brightness/Contrast… | Layer › New Adjustment Layer | `{"brightness":-150..150=0,"contrast":-50..100=0,"legacy":bool=false}` | ✅ |
| `layer.newAdjustmentLayer.channelMixer` | Channel Mixer… | Layer › New Adjustment Layer | `{"red":json,"green":json,"blue":json,"gray":json,"monochrome":bool=false} (per output channel [red %, green %, blue %, constant %] in -200..200; gray = the monochrome mix)` | ✅ |
| `layer.newAdjustmentLayer.colorBalance` | Color Balance… | Layer › New Adjustment Layer | `{"shadows":json,"midtones":json,"highlights":json,"preserveLuminosity":bool=true} (each tone [cyan-red, magenta-green, yellow-blue] in -100..100)` | ✅ |
| `layer.newAdjustmentLayer.colorLookup` | Color Lookup… | Layer › New Adjustment Layer | `{"lut":"none\|warm\|cool\|tealOrange\|bleachBypass\|fadedFilm\|dayForNight\|monoContrast\|crossProcess"="none","file":text,"interpolation":"trilinear\|tetrahedral"="trilinear","dither":bool=false,"data":json} (file: .cube/.3dl/.look path; data: file text + "fileName")` | ⚠️ بلا `file` |
| `layer.newAdjustmentLayer.curves` | Curves… | Layer › New Adjustment Layer | `{"points":json,"red":json,"green":json,"blue":json} (curves as [[in,out],…] in 0..255, 2..19 points: points = composite; red/green/blue, gray, cyan/magenta/yellow/black or lightness/a/b per channel)` | ✅ |
| `layer.newAdjustmentLayer.exposure` | Exposure… | Layer › New Adjustment Layer | `{"exposure":-20..20=0,"offset":-0.5..0.5=0,"gamma":0.01..9.99=1}` | ✅ |
| `layer.newAdjustmentLayer.gradientMap` | Gradient Map… | Layer › New Adjustment Layer | `{"stops":json,"reverse":bool=false,"dither":bool=false} (stops [[location 0..1, "#rrggbb"], …], 2..64)` | ✅ |
| `layer.newAdjustmentLayer.hueSaturation` | Hue/Saturation… | Layer › New Adjustment Layer | `{"hue":-180..180=0,"saturation":-100..100=0,"lightness":-100..100=0,"colorize":bool=false,"reds":json,"yellows":json,"greens":json,"cyans":json,"blues":json,"magentas":json} (per range {"hue","saturation","lightness","range":[4 hue degrees]}; colorize: hue 0..360, saturation 0..100)` | ✅ |
| `layer.newAdjustmentLayer.invert` | Invert | Layer › New Adjustment Layer | `{}` | ✅ |
| `layer.newAdjustmentLayer.levels` | Levels… | Layer › New Adjustment Layer | `{"inBlack":0..253=0,"gamma":0.01..9.99=1,"inWhite":2..255=255,"outBlack":0..255=0,"outWhite":0..255=255,"red":json,"green":json,"blue":json} (top level = composite; per channel {"inBlack","gamma","inWhite","outBlack","outWhite"} under red/green/blue, gray, cyan/magenta/yellow/black or lightness/a/b)` | ✅ |
| `layer.newAdjustmentLayer.photoFilter` | Photo Filter… | Layer › New Adjustment Layer | `{"filter":"warming85\|warmingLBA\|warming81\|cooling80\|coolingLBB\|cooling82\|red\|orange\|yellow\|green\|cyan\|blue\|violet\|magenta\|sepia\|deepRed\|deepBlue\|deepEmerald\|deepYellow\|underwater","color":"#rrggbb","density":0..100=25,"preserveLuminosity":bool=true}` | ✅ |
| `layer.newAdjustmentLayer.posterize` | Posterize… | Layer › New Adjustment Layer | `{"levels":2..255=4}` | ✅ |
| `layer.newAdjustmentLayer.selectiveColor` | Selective Color… | Layer › New Adjustment Layer | `{"method":"relative\|absolute"="relative","colors":"reds\|yellows\|greens\|cyans\|blues\|magentas\|whites\|neutrals\|blacks"="reds","cyan":-100..100=0,"magenta":-100..100=0,"yellow":-100..100=0,"black":-100..100=0,"reds":json} (per-range [c,m,y,k] arrays: reds yellows greens cyans blues magentas whites neutrals blacks)` | ✅ |
| `layer.newAdjustmentLayer.threshold` | Threshold… | Layer › New Adjustment Layer | `{"level":1..255=128}` | ✅ |
| `layer.newAdjustmentLayer.vibrance` | Vibrance… | Layer › New Adjustment Layer | `{"vibrance":-100..100=0,"saturation":-100..100=0}` | ✅ |
| `layer.newFillLayer.gradient` | Gradient… | Layer › New Fill Layer | `{"from":"#rrggbb","to":"#rrggbb","angle":deg=90,"style":"linear\|radial\|angle\|reflected\|diamond","reverse":bool}` | ✅ |
| `layer.newFillLayer.pattern` | Pattern… | Layer › New Fill Layer | `{"pattern":id\|name?=first library pattern,"scale":1..1000=100,"angle":deg=0,"link":bool=true,"phase":[x,y]?}` | ✅ |
| `layer.newFillLayer.solidColor` | Solid Color… | Layer › New Fill Layer | `{"color":"#rrggbb"=foreground}` | ✅ |
| `layer.newLayerBasedSlice` | New Layer Based Slice | Layer | `{"layer":id?,"name":str?,"url":str?,"alt":str?} (follows the layer's bounds with effects) → {slice, rect}` | ✅ |
| `layer.pickAt` | Auto-Select Layer | — | `{"x":px,"y":px,"target":"layer\|group"="layer","select":bool=true,"mode":"replace\|toggle\|add"="replace","list":bool=false (return every layer with pixels there, topmost first)} → {layer} \| {layers}` | ✅ |
| `layer.quickExportAsPng` | Quick Export as PNG | Layer | `{"layer":id?,"path":text}` | ⚠️ بلا `path` |
| `layer.rasterize.allLayers` | All Layers | Layer › Rasterize | `{}` | ✅ |
| `layer.rasterize.fillContent` | Fill Content | Layer › Rasterize | `{"layer":id?}` | ✅ |
| `layer.rasterize.layer` | Layer | Layer › Rasterize | `{"layer":id?}` | ✅ |
| `layer.rasterize.shape` | Rasterize Shape | — | `{"layer":id?}` | ✅ |
| `layer.rasterize.smartObject` | Smart Object | Layer › Rasterize | `{"layer":id?}` | ✅ |
| `layer.rasterize.type` | Type | Layer › Rasterize | `{"layer":id?}` | ✅ |
| `layer.rasterize.vectorMask` | Rasterize Vector Mask | — | `{"layer":id?} (multiplied into the layer mask)` | ✅ |
| `layer.rasterize.video` | Video | Layer › Rasterize | `{} → {}` | ✅ |
| `layer.releaseClippingMask` | Release Clipping Mask | Layer | `{"layer":id?}` | ✅ |
| `layer.renameLayer` | Rename Layer | Layer | `{"layer":id?,"name":str}` | ✅ |
| `layer.select` | Select Layer | — | `{"layer":id,"mode":"replace\|toggle\|range\|add"="replace"} (toggle = ⌘-click, range = ⇧-click)` | ✅ |
| `layer.selectAbove` | Select Layer Above | — | `{} (follows the Layers panel's rows; collapsed groups are one row)` | ✅ |
| `layer.selectBelow` | Select Layer Below | — | `{} (follows the Layers panel's rows; collapsed groups are one row)` | ✅ |
| `layer.selectBottom` | Select Bottom Layer | — | `{} (follows the Layers panel's rows; collapsed groups are one row)` | ✅ |
| `layer.selectLinkedLayers` | Select Linked Layers | Layer | `{}` | ✅ |
| `layer.selectTop` | Select Top Layer | — | `{} (follows the Layers panel's rows; collapsed groups are one row)` | ✅ |
| `layer.setAdjustment` | Adjustment Properties | — | `{"layer":id?, …params of that adjustment kind}` | ⚠️ بلا `file` |
| `layer.setEffectsExpanded` | Expand/Collapse Effects | — | `{"layer":id?,"expanded":bool?,"all":bool?} (no expanded: toggle; all: every layer with effects; view state, not an undo step)` | ✅ |
| `layer.setExpanded` | Expand/Collapse Group | — | `{"layer":id?,"expanded":bool?,"all":bool?} (no expanded: toggle; all: every group; not an undo step)` | ✅ |
| `layer.setProps` | Layer Properties | — | `{"layer":id?,"name":str?,"visible":bool?,"opacity":0..1?,"fill":0..1?,"blend":"Multiply\|…"?,"clipped":bool?,"locked":bool?,"locks":{"transparency","pixels","position","artboard","all":bool}?,"channels":[bool,…]? (Advanced Blending: which colour channels blend, R G B / C M Y K / L a b)}` | ✅ |
| `layer.showLayers` | Show Layers | — | `{"layer":id?}` | ✅ |
| `layer.smartFilter.blendingOptions` | Blending Options… | Layer › Smart Filter | `{"layer":id?,"index":u32? (0 = bottom; default top),"blend":str?,"opacity":0..1?}` | ✅ |
| `layer.smartFilter.clearSmartFilters` | Clear Smart Filters | Layer › Smart Filter | `{"layer":id?}` | ✅ |
| `layer.smartFilter.delete` | Delete Smart Filter | — | `{"layer":id?,"index":u32?}` | ✅ |
| `layer.smartFilter.deleteFilterMask` | Delete Filter Mask | Layer › Smart Filter | `{"layer":id?}` | ✅ |
| `layer.smartFilter.disableFilterMask` | Disable Filter Mask | Layer › Smart Filter | `{"layer":id?,"enabled":bool? (default: toggle)}` | ✅ |
| `layer.smartFilter.disableSmartFilters` | Disable Smart Filters | Layer › Smart Filter | `{"layer":id?,"enabled":bool? (default: toggle)}` | ✅ |
| `layer.smartFilter.move` | Move Smart Filter | — | `{"layer":id?,"index":u32?,"to":u32}` | ✅ |
| `layer.smartFilter.setParams` | Edit Smart Filter | — | `{"layer":id?,"index":u32?,"params":{…} (merged)}` | ✅ |
| `layer.smartFilter.setVisible` | Show/Hide Smart Filter | — | `{"layer":id?,"index":u32?,"visible":bool? (default: toggle)}` | ✅ |
| `layer.smartObjects.convertToEmbedded` | Convert to Embedded | Layer › Smart Objects | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.convertToLinked` | Convert to Linked… | Layer › Smart Objects | `{"layer":id?,"path":str} (writes the contents there)` | ⛔ |
| `layer.smartObjects.convertToSmartObject` | Convert to Smart Object | Layer › Smart Objects | `{"layer":id?}` | ✅ |
| `layer.smartObjects.editContents` | Edit Contents | Layer › Smart Objects | `{"layer":id?} → opens the contents as a new document; saving (layer.smartObjects.saveContents) or closing it updates the smart object` | ⛔ |
| `layer.smartObjects.exportContents` | Export Contents… | Layer › Smart Objects | `{"layer":id?,"path":str}` | ⛔ |
| `layer.smartObjects.newSmartObjectViaCopy` | New Smart Object via Copy | Layer › Smart Objects | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.perspectiveWarp` | Perspective Warp | Layer › Smart Objects | `{"planes":[{"src":[[x,y]×4],"dst":[[x,y]×4]}…] (corners clockwise from top-left; corners that coincide in src are linked),"straighten":"horizontal\|vertical\|auto"?,"interpolation":"bicubic\|bilinear\|nearest","layer":id?}` | ⛔ |
| `layer.smartObjects.puppetWarp` | Puppet Warp | Layer › Smart Objects | `{"pins":[{"src":[x,y],"dst":[x,y],"rotate":deg?,"depth":n?}…],"mode":"rigid\|normal\|distort"="normal","density":"fewer\|normal\|more"="normal","expansion":px=2,"interpolation":"bicubic\|bilinear\|nearest","layer":id?} — mesh over the opaque region, as-rigid-as-possible; on a smart object it becomes a smart filter` | ⛔ |
| `layer.smartObjects.rasterize` | Rasterize | Layer › Smart Objects | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.relinkToFile` | Relink to File… | Layer › Smart Objects | `{"layer":id?,"path":str}` | ⛔ |
| `layer.smartObjects.replaceContents` | Replace Contents… | Layer › Smart Objects | `{"layer":id?,"path":str}` | ⛔ |
| `layer.smartObjects.revealInFinder` | Reveal in Finder | Layer › Smart Objects | `{"dryRun":bool=false}` | ⛔ |
| `layer.smartObjects.saveContents` | Save Contents | — | `{} (in an Edit Contents document)` | ⛔ |
| `layer.smartObjects.stackMode.entropy` | Entropy | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.kurtosis` | Kurtosis | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.maximum` | Maximum | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.mean` | Mean | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.median` | Median | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.minimum` | Minimum | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.none` | None | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.range` | Range | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.skewness` | Skewness | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.standardDeviation` | Standard Deviation | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.summation` | Summation | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.stackMode.variance` | Variance | Layer › Smart Objects › Stack Mode | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.updateAllModifiedContent` | Update All Modified Content | Layer › Smart Objects | `{}` | ⛔ |
| `layer.smartObjects.updateModifiedContent` | Update Modified Content | Layer › Smart Objects | `{"layer":id?}` | ⛔ |
| `layer.smartObjects.warp` | Warp | Layer › Smart Objects | `{"layer":id?,"rect":[x0,y0,x1,y1]? (warp box; default = layer content ∩ selection),"style":"custom\|none\|arc\|arcLower\|arcUpper\|arch\|bulge\|shellLower\|shellUpper\|flag\|wave\|fish\|rise\|fisheye\|inflate\|squeeze\|twist","bend":%=50,"hDistort":%,"vDistort":%,"vertical":bool,"mesh":{"us":[0,…,1],"vs":[0,…,1],"points":[[x,y]…]} ((3c+1)×(3r+1) control points, row-major, document px),"grid":[cols,rows]?,"warp":{full warp object}?,"interpolation":"bicubic\|bilinear\|nearest"}` | ⛔ |
| `layer.stampDown` | Stamp Down | — | `{} → {layer} (a copy of the active layer merged into the pixel layer below; several selected: into a new layer above them)` | ✅ |
| `layer.stampVisible` | Stamp Visible | — | `{} → {layer} (every visible layer merged into a new layer above the active one; the originals stay)` | ✅ |
| `layer.translate` | Move Layer | — | `{"layer":id?,"dx":i32,"dy":i32} (no layer: every selected layer; linked layers follow)` | ✅ |
| `layer.ungroupLayers` | Ungroup Layers | Layer | `{"layer":id?}` | ✅ |
| `layer.vectorMask.add` | Add Vector Mask | Layer › Vector Mask | `{"layer":id?,"path":{…}? \| "name":str\|"work"? (copy a document path),"hide":bool=false (Hide All = inverted)} → vector mask info. Without a path the mask reveals all.` | ✅ |
| `layer.vectorMask.currentPath` | Vector Mask: Current Path | — | `{"layer":id?,"name":str\|"work"="work"}` | ✅ |
| `layer.vectorMask.delete` | Delete Vector Mask | Layer › Vector Mask | `{"layer":id?}` | ✅ |
| `layer.vectorMask.edit` | Edit Vector Mask | — | `{"layer":id?,"path":{…}?,"enabled":bool?,"linked":bool?,"density":0..100?,"feather":px?,"invert":true?}. path: {"subpaths":[{"closed":bool=true,"op":"combine\|subtract\|intersect\|exclude","knots":[[x,y] \| {"anchor":[x,y],"in":[x,y],"out":[x,y],"smooth":bool}]}],"fillRule":"nonzero\|evenodd","inverted":bool}` | ✅ |
| `layer.vectorMask.enabled` | Enable Vector Mask | — | `{"layer":id?,"enabled":bool? (default: toggle)}` | ✅ |
| `layer.vectorMask.fromPath` | Vector Mask from Current Path | Layer › Vector Mask | `{"layer":id?,"name":str\|"work"="work"}` | ✅ |
| `layer.vectorMask.hideAll` | Vector Mask: Hide All | — | `{"layer":id?}` | ✅ |
| `layer.vectorMask.info` | Vector Mask Info | — | `{"layer":id?} → {layer,path,enabled,linked,density,feather}` | ✅ |
| `layer.vectorMask.linked` | Link Vector Mask | — | `{"layer":id?,"linked":bool? (default: toggle)}` | ✅ |
| `layer.vectorMask.revealAll` | Vector Mask: Reveal All | — | `{"layer":id?}` | ✅ |
| `layer.videoLayers.deleteFrame` | Delete Frame | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.duplicateFrame` | Duplicate Frame | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.insertBlankFrame` | Insert Blank Frame | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.interpretFootage` | Interpret Footage… | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.newBlankVideoLayer` | New Blank Video Layer | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.newVideoLayerFromFile` | New Video Layer from File… | Layer › Video Layers | `{} → {}` | ⛔ |
| `layer.videoLayers.rasterize` | Rasterize | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.reloadFrame` | Reload Frame | Layer › Video Layers | `{} → {}` | ⛔ |
| `layer.videoLayers.replaceFootage` | Replace Footage… | Layer › Video Layers | `{} → {}` | ⛔ |
| `layer.videoLayers.restoreAllFrames` | Restore All Frames | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.restoreFrame` | Restore Frame | Layer › Video Layers | `{} → {}` | ✅ |
| `layer.videoLayers.showAlteredVideo` | Show Altered Video | Layer › Video Layers | `{} → {}` | ✅ |

<a id="text"></a>
## Text — النص (54)

أوامر `type.*` (بدون أوامر الخطوط) و`edit.findAndReplaceText`.

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `edit.findAndReplaceText` | Find and Replace Text… | Edit | `{"find":text,"replace":text,"action":"changeAll\|find\|change\|changeFind","caseSensitive":bool=false,"wholeWord":bool=false,"forward":bool=true,"allLayers":bool=true}` | ✅ |
| `type.antiAlias.crisp` | Crisp | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.antiAlias.none` | None | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.antiAlias.sharp` | Sharp | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.antiAlias.smooth` | Smooth | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.antiAlias.strong` | Strong | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.antiAlias.windows` | Windows | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.antiAlias.windowsLcd` | Windows LCD | Type › Anti-Alias | `{"layer":id?}` | ✅ |
| `type.characterStyle.apply` | Apply Character Style | — | `{"id":u32\|0\|null (0/null: None / Basic Paragraph),"clearOverrides":bool=false (Alt-click),"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)}` | ✅ |
| `type.characterStyle.clearOverride` | Clear Override | — | `{"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)}` | ✅ |
| `type.characterStyle.delete` | Delete Style | — | `{"id":u32} (text keeps its formatting as overrides)` | ✅ |
| `type.characterStyle.duplicate` | Duplicate Style | — | `{"id":u32}` | ✅ |
| `type.characterStyle.list` | List Character Styles | — | `{"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)} → {"styles":[{"id","name",attributes,"resolved"}],"current":{"character":id\|null (mixed),"characterOverride":bool,"paragraph":id\|null,"paragraphOverride":bool}}` | ✅ |
| `type.characterStyle.new` | New Character Style | — | `{"name":str?,"attrs":{model fields as in type.info ("size_pt":36,"font_family":"Inter","align":"Center",…) or Character/Paragraph panel keys as in type.setStyle ("size":36,"font":"Inter","color":"#rrggbb","align":"center",…)}?,"fromSelection":bool=true (start from the targeted text's formatting),"apply":bool=false,"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)} → {"id","name"}` | ✅ |
| `type.characterStyle.redefine` | Redefine Character Style | — | `{"id":u32? (default: the targeted text's style),"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)} (the style takes the formatting of the start of the targeted text)` | ✅ |
| `type.characterStyle.rename` | Rename Style | — | `{"id":u32,"name":str}` | ✅ |
| `type.characterStyle.set` | Character Style Options | — | `{"id":u32 (paragraph: 0 = Basic Paragraph),"name":str?,"attrs":{model fields as in type.info ("size_pt":36,"font_family":"Inter","align":"Center",…) or Character/Paragraph panel keys as in type.setStyle ("size":36,"font":"Inter","color":"#rrggbb","align":"center",…)},"replace":bool=false (drop attributes not given),"clear":[field]?} (text using the style updates, overrides kept)` | ✅ |
| `type.convertToParagraphText` | Convert to Paragraph Text | Type | `{"layer":id?}` | ✅ |
| `type.convertToPointText` | Convert to Point Text | Type | `{"layer":id?}` | ✅ |
| `type.convertToShape` | Convert to Shape | Type | `{"layer":id?}` | ✅ |
| `type.create` | New Type Layer | Layer › New | `{"x":px,"y":px (baseline anchor of point text),"text":str,"box":[x,y,w,h]? (paragraph text),"name":str?,"align":"left\|center\|right\|justify…"?, …character keys: "font","size":pt=12,"color",…}` | ✅ |
| `type.createWorkPath` | Create Work Path | Type | `{"layer":id?}` | ✅ |
| `type.edit` | Edit Type | — | `{"layer":id?,"text":str? (replace all, styles kept),"replace":{"start":char,"end":char,"text":str}?,"runs":[{"start":char,"end":char,…character keys}]?,"box":[x,y,w,h]? (to paragraph text),"point":[x,y]? (to point text),"move":[dx,dy]?,"transform":[a,b,c,d,e,f]?,"antialias":"none\|sharp\|crisp\|strong\|smooth"?,"name":str?,"kerning":1/1000em\|"metrics"\|"optical"\|"off"? (with "range":[startChar,endChar]?, default all),"kernPair":{"at":caretChar,"by":1/1000em}? (Photoshop Alt+←/→: the pair before the caret becomes manual, its current kerning + by)}` | ✅ |
| `type.info` | Type Layer Info | — | `{"layer":id?} → text, runs/paragraphs (char offsets + styles), shape, transform, laid-out lines (text space px), bounds` | ✅ |
| `type.insertText` | Insert Glyph | — | `{"layer":id?,"text":str,"at":char? (default: end of text),"range":[startChar,endChar]? (replaced),"label":str?} → {"layer","caret"}` | ✅ |
| `type.loadDefaultTypeStyles` | Load Default Type Styles | Type | `{"layer":id?}` | ✅ |
| `type.openType.contextualAlternates` | Contextual Alternates | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.discretionaryLigatures` | Discretionary Ligatures | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.fractions` | Fractions | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.oldstyle` | Oldstyle | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.ordinals` | Ordinals | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.ornaments` | Ornaments | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.standardLigatures` | Standard Ligatures | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.stylisticAlternates` | Stylistic Alternates | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.swash` | Swash | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.openType.titlingAlternates` | Titling Alternates | Type › OpenType | `{"layer":id?,"on":bool? (default: toggle),"range":[startChar,endChar]? (default all)}` | ✅ |
| `type.orientation.horizontal` | Horizontal | Type › Orientation | `{"layer":id?}` | ✅ |
| `type.orientation.vertical` | Vertical | Type › Orientation | `{"layer":id?}` | ✅ |
| `type.paragraphStyle.apply` | Apply Paragraph Style | — | `{"id":u32\|0\|null (0/null: None / Basic Paragraph),"clearOverrides":bool=false (Alt-click),"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)}` | ✅ |
| `type.paragraphStyle.clearOverride` | Clear Override | — | `{"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)}` | ✅ |
| `type.paragraphStyle.delete` | Delete Style | — | `{"id":u32} (text keeps its formatting as overrides)` | ✅ |
| `type.paragraphStyle.duplicate` | Duplicate Style | — | `{"id":u32}` | ✅ |
| `type.paragraphStyle.list` | List Paragraph Styles | — | `{"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)} → {"styles":[{"id","name",attributes,"resolved"}],"current":{"character":id\|null (mixed),"characterOverride":bool,"paragraph":id\|null,"paragraphOverride":bool}}` | ✅ |
| `type.paragraphStyle.new` | New Paragraph Style | — | `{"name":str?,"attrs":{model fields as in type.info ("size_pt":36,"font_family":"Inter","align":"Center",…) or Character/Paragraph panel keys as in type.setStyle ("size":36,"font":"Inter","color":"#rrggbb","align":"center",…)}?,"fromSelection":bool=true (start from the targeted text's formatting),"apply":bool=false,"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)} → {"id","name"}` | ✅ |
| `type.paragraphStyle.redefine` | Redefine Paragraph Style | — | `{"id":u32? (default: the targeted text's style),"layer":id? \| "layers":[id]? (default: the selected type layers),"range":[startChar,endChar]? (one layer; default all text)} (the style takes the formatting of the start of the targeted text)` | ✅ |
| `type.paragraphStyle.rename` | Rename Style | — | `{"id":u32,"name":str}` | ✅ |
| `type.paragraphStyle.set` | Paragraph Style Options | — | `{"id":u32 (paragraph: 0 = Basic Paragraph),"name":str?,"attrs":{model fields as in type.info ("size_pt":36,"font_family":"Inter","align":"Center",…) or Character/Paragraph panel keys as in type.setStyle ("size":36,"font":"Inter","color":"#rrggbb","align":"center",…)},"replace":bool=false (drop attributes not given),"clear":[field]?} (text using the style updates, overrides kept)` | ✅ |
| `type.pasteLoremIpsum` | Paste Lorem Ipsum | Type | `{"layer":id?,"at":char? (default end),"new":bool=false (new paragraph text layer)}` | ✅ |
| `type.rasterize` | Rasterize Type | Layer › Rasterize | `{"layer":id?}` | ✅ |
| `type.rasterizeTypeLayer` | Rasterize Type Layer | Type | `{"layer":id?}` | ✅ |
| `type.saveDefaultTypeStyles` | Save Default Type Styles | Type | `{} (from the active type layer; new type layers start from them)` | ✅ |
| `type.setStyle` | Set Type Style | — | `{"layer":id?,"range":[startChar,endChar]? (default all), "font":str,"fontStyle":str,"weight":100..900,"italic":bool,"size":pt,"color":"#rrggbb"\|[r,g,b,a],"tracking":1/1000em,"leading":pt\|"auto","baselineShift":pt,"horizontalScale":%,"verticalScale":%,"underline":bool,"strikethrough":bool,"fauxBold":bool,"fauxItalic":bool,"kerning":1/1000em (manual, after each character)\|"metrics"\|"optical"\|"off","caps":"normal\|small\|all","ligatures":bool,"discretionaryLigatures":bool,"features":{"ss01":1},"variations":{"wght":650},"language":str, paragraph keys: "align":"left\|center\|right\|justify\|justifyCenter\|justifyRight\|justifyAll","firstLineIndent":pt,"startIndent":pt,"endIndent":pt,"spaceBefore":pt,"spaceAfter":pt,"autoLeading":%,"direction":"auto\|ltr\|rtl","hyphenate":bool}` | ✅ |
| `type.updateAllTextLayers` | Update All Text Layers | Type | `{}` | ✅ |
| `type.warpText` | Warp Text… | Type | `{"layer":id?,"style":"none\|arc\|arcLower\|arcUpper\|arch\|bulge\|shellLower\|shellUpper\|flag\|wave\|fish\|rise\|fisheye\|inflate\|squeeze\|twist"="arc","bend":-100..100=50,"horizontalDistortion":-100..100=0,"verticalDistortion":-100..100=0,"orientation":"horizontal\|vertical"="horizontal"}` | ✅ |

<a id="font"></a>
## Font — الخطوط (3)

كل أمر يخص الخطوط. الخطوط تُحمَّل من مجلدات خطوط النظام فقط (لا يوجد أمر لتحميل ملف TTF).

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `type.fonts` | List Fonts | — | `{"family":str? (faces of one family)}` | ✅ |
| `type.replaceAllMissingFonts` | Replace All Missing Fonts | Type | `{} (with the default family)` | ✅ |
| `type.resolveMissingFonts` | Resolve Missing Fonts… | Type | `{"map":{"Missing Family":"Installed Family"}?} (no map: list the missing families)` | ✅ |

<a id="image"></a>
## Image — الصورة (64)

أوامر `image.*` (المقاس، اللوحة، الوضع، التعديلات المباشرة).

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `image.adjustments.blackWhite` | Black & White… | Image › Adjustments | `{"reds":-200..300=40,"yellows":-200..300=60,"greens":-200..300=40,"cyans":-200..300=60,"blues":-200..300=20,"magentas":-200..300=80,"tint":bool=false,"tintColor":"#rrggbb"}` | ✅ |
| `image.adjustments.brightnessContrast` | Brightness/Contrast… | Image › Adjustments | `{"brightness":-150..150=0,"contrast":-50..100=0,"legacy":bool=false}` | ✅ |
| `image.adjustments.channelMixer` | Channel Mixer… | Image › Adjustments | `{"red":json,"green":json,"blue":json,"gray":json,"monochrome":bool=false} (per output channel [red %, green %, blue %, constant %] in -200..200; gray = the monochrome mix)` | ✅ |
| `image.adjustments.colorBalance` | Color Balance… | Image › Adjustments | `{"shadows":json,"midtones":json,"highlights":json,"preserveLuminosity":bool=true} (each tone [cyan-red, magenta-green, yellow-blue] in -100..100)` | ✅ |
| `image.adjustments.colorLookup` | Color Lookup… | Image › Adjustments | `{"lut":"none\|warm\|cool\|tealOrange\|bleachBypass\|fadedFilm\|dayForNight\|monoContrast\|crossProcess"="none","file":text,"interpolation":"trilinear\|tetrahedral"="trilinear","dither":bool=false,"data":json} (file: .cube/.3dl/.look path; data: file text + "fileName")` | ⚠️ بلا `file` |
| `image.adjustments.colorLookup.list` | List Color Lookup Looks | — | `{}` | ✅ |
| `image.adjustments.curves` | Curves… | Image › Adjustments | `{"points":json,"red":json,"green":json,"blue":json} (curves as [[in,out],…] in 0..255, 2..19 points: points = composite; red/green/blue, gray, cyan/magenta/yellow/black or lightness/a/b per channel)` | ✅ |
| `image.adjustments.desaturate` | Desaturate | Image › Adjustments | `{}` | ✅ |
| `image.adjustments.equalize` | Equalize | Image › Adjustments | `{}` | ✅ |
| `image.adjustments.exposure` | Exposure… | Image › Adjustments | `{"exposure":-20..20=0,"offset":-0.5..0.5=0,"gamma":0.01..9.99=1}` | ✅ |
| `image.adjustments.gradientMap` | Gradient Map… | Image › Adjustments | `{"stops":json,"reverse":bool=false,"dither":bool=false} (stops [[location 0..1, "#rrggbb"], …], 2..64)` | ✅ |
| `image.adjustments.hdrToning` | HDR Toning… | Image › Adjustments | `{"radius":1..500=30,"strength":0.1..4=0.5,"gamma":0.1..2=1,"exposure":-5..5=0,"detail":-100..300=30,"shadow":-100..100=0,"highlight":-100..100=0,"vibrance":-100..100=0,"saturation":-100..100=20,"curve":[[in,out],…] 0..255} (flattens the image)` | ✅ |
| `image.adjustments.hueSaturation` | Hue/Saturation… | Image › Adjustments | `{"hue":-180..180=0,"saturation":-100..100=0,"lightness":-100..100=0,"colorize":bool=false,"reds":json,"yellows":json,"greens":json,"cyans":json,"blues":json,"magentas":json} (per range {"hue","saturation","lightness","range":[4 hue degrees]}; colorize: hue 0..360, saturation 0..100)` | ✅ |
| `image.adjustments.invert` | Invert | Image › Adjustments | `{}` | ✅ |
| `image.adjustments.levels` | Levels… | Image › Adjustments | `{"inBlack":0..253=0,"gamma":0.01..9.99=1,"inWhite":2..255=255,"outBlack":0..255=0,"outWhite":0..255=255,"red":json,"green":json,"blue":json} (top level = composite; per channel {"inBlack","gamma","inWhite","outBlack","outWhite"} under red/green/blue, gray, cyan/magenta/yellow/black or lightness/a/b)` | ✅ |
| `image.adjustments.matchColor` | Match Color… | Image › Adjustments | `{"source":doc,"sourceLayer":json,"luminance":1..200=100,"intensity":1..200=100,"fade":0..100=0,"neutralize":bool=false,"useSelectionInSource":bool=false,"useSelectionInTarget":bool=false} (source: document index; sourceLayer: layer id, default the merged image)` | ✅ |
| `image.adjustments.photoFilter` | Photo Filter… | Image › Adjustments | `{"filter":"warming85\|warmingLBA\|warming81\|cooling80\|coolingLBB\|cooling82\|red\|orange\|yellow\|green\|cyan\|blue\|violet\|magenta\|sepia\|deepRed\|deepBlue\|deepEmerald\|deepYellow\|underwater","color":"#rrggbb","density":0..100=25,"preserveLuminosity":bool=true}` | ✅ |
| `image.adjustments.posterize` | Posterize… | Image › Adjustments | `{"levels":2..255=4}` | ✅ |
| `image.adjustments.replaceColor` | Replace Color… | Image › Adjustments | `{"color":json,"fuzziness":0..200=40,"hue":-180..180=0,"saturation":-100..100=0,"lightness":-100..100=0} (color: "#rrggbb", default the foreground colour)` | ✅ |
| `image.adjustments.selectiveColor` | Selective Color… | Image › Adjustments | `{"method":"relative\|absolute"="relative","colors":"reds\|yellows\|greens\|cyans\|blues\|magentas\|whites\|neutrals\|blacks"="reds","cyan":-100..100=0,"magenta":-100..100=0,"yellow":-100..100=0,"black":-100..100=0,"reds":json} (per-range [c,m,y,k] arrays: reds yellows greens cyans blues magentas whites neutrals blacks)` | ✅ |
| `image.adjustments.shadowsHighlights` | Shadows/Highlights… | Image › Adjustments | `{"shadowAmount":0..100=35,"shadowTone":0..100=50,"shadowRadius":0..2500=30,"highlightAmount":0..100=0,"highlightTone":0..100=50,"highlightRadius":0..2500=30,"color":-100..100=20,"midtone":-100..100=0,"blackClip":0..50=0.01,"whiteClip":0..50=0.01}` | ✅ |
| `image.adjustments.threshold` | Threshold… | Image › Adjustments | `{"level":1..255=128}` | ✅ |
| `image.adjustments.vibrance` | Vibrance… | Image › Adjustments | `{"vibrance":-100..100=0,"saturation":-100..100=0}` | ✅ |
| `image.analysis.countTool` | Count Tool | Image › Analysis | `{} → count groups and markers (edit with count.*)` | ✅ |
| `image.analysis.info` | Analysis Info | — | `{} → scale, ruler readout, count groups, note and log counts` | ✅ |
| `image.analysis.placeScaleMarker` | Place Scale Marker… | Image › Analysis | `{"length":logical units=nice ≈ width/5,"font":str?,"fontSize":pt=12,"displayText":bool=true,"textPosition":"top\|bottom"="bottom","color":"black\|white"="black"}` | ✅ |
| `image.analysis.recordMeasurements` | Record Measurements | Image › Analysis | `{"source":"auto\|selection\|ruler\|count"="auto"} → appended Measurement Log rows (selection: summary + one row per feature)` | ✅ |
| `image.analysis.rulerTool` | Ruler Tool | Image › Analysis | `{"start":[x,y],"end":[x,y],"protractor":[x,y]\|null?,"clear":bool=false} (no params: read) → X/Y/W/H/angle/L1/L2` | ✅ |
| `image.analysis.selectDataPoints` | Select Data Points… | Image › Analysis | `{"selection":[keys]\|{key:bool}?,"ruler":[keys]\|{key:bool}?,"count":[keys]\|{key:bool}?,"reset":bool=false} (keys: label,dateTime,document,source,scale,scaleUnits,scaleFactor,count,area,perimeter,circularity,height,width,grayMin,grayMax,grayMean,grayMedian,integratedDensity,histogram,length,angle)` | ✅ |
| `image.analysis.setMeasurementScale` | Set Measurement Scale… | Image › Analysis | `{"preset":"default\|custom"="custom","pixelLength":px,"logicalLength":number,"units":str (e.g. "mm")} (no params: read the scale)` | ✅ |
| `image.analysis.straightenLayer` | Straighten Layer | — | `{"crop":bool=(active layer is the Background)} (rotates so the ruler line is level; crop = rotate the canvas and crop to the image)` | ✅ |
| `image.applyDataSet` | Apply Data Set… | Image | `{name\|index} → {applied, index}: sets layer visibility/text/pixels from the data set (one history step)` | ⛔ |
| `image.applyImage` | Apply Image… | Image | `{"source":{"document":index?,"layer":id\|"merged"="merged","channel":"composite"\|"red\|…"\|index\|"selection"\|"transparency"\|"mask"="composite","invert":bool=false},"blending":"normal\|multiply\|screen\|overlay\|softLight\|hardLight\|colorDodge\|colorBurn\|darken\|lighten\|difference\|exclusion\|linearBurn\|linearDodge\|add\|subtract\|…"="multiply","opacity":0..100=100,"scale":1..2=1,"offset":-255..255=0,"preserveTransparency":bool=false,"mask":{"document","layer","channel","invert"}?,"sourceChannel\|sourceDocument\|sourceLayer\|sourceInvert\|maskChannel\|…":flat form of source/mask?}` | ✅ |
| `image.autoColor` | Auto Color | Image | `{}` | ✅ |
| `image.autoContrast` | Auto Contrast | Image | `{}` | ✅ |
| `image.autoTone` | Auto Tone | Image | `{}` | ✅ |
| `image.calculations` | Calculations… | Image | `{"source1":{"document","layer","channel","invert"},"source2":{…},"blending":"multiply\|…"="multiply","opacity":0..100=100,"scale":1..2=1,"offset":-255..255=0,"mask":{…}?,"result":"newChannel\|newDocument\|selection"="newChannel","name":str?}` | ✅ |
| `image.canvasSize` | Canvas Size… | Image | `{"width":px,"height":px,"relative":bool=false,"anchor":"topLeft\|top\|topRight\|left\|center\|right\|bottomLeft\|bottom\|bottomRight"="center","extensionColor":"background\|foreground\|white\|black\|transparent\|#rrggbb"="background"}` | ✅ |
| `image.crop` | Crop | Image | `{"x":px,"y":px,"width":px,"height":px,"deleteCroppedPixels":bool=true}` | ✅ |
| `image.duplicate` | Duplicate… | Image | `{"name":str,"mergedOnly":bool=false}` | ✅ |
| `image.imageRotation.180` | 180° | Image › Image Rotation | `{}` | ✅ |
| `image.imageRotation.90ccw` | 90° Counter Clockwise | Image › Image Rotation | `{}` | ✅ |
| `image.imageRotation.90cw` | 90° Clockwise | Image › Image Rotation | `{}` | ✅ |
| `image.imageRotation.flipCanvasHorizontal` | Flip Canvas Horizontal | Image › Image Rotation | `{}` | ✅ |
| `image.imageRotation.flipCanvasVertical` | Flip Canvas Vertical | Image › Image Rotation | `{}` | ✅ |
| `image.imageSize` | Image Size… | Image | `{"width":px,"height":px,"resolution":ppi,"resample":"bicubic\|bilinear\|nearest\|lanczos\|preserveDetails\|none"="bicubic"}` | ✅ |
| `image.mode.bitmap` | Bitmap… | Image › Mode | `{"method":"diffusion\|threshold\|pattern\|halftone"="diffusion","frequency":1..999=53,"angle":-180..180=45,"shape":"round\|ellipse\|line\|square\|diamond\|cross"="round"} (halftone frequency in lines/inch; flattens)` | ✅ |
| `image.mode.bits16` | 16 Bits/Channel | Image › Mode | `{}` | ✅ |
| `image.mode.bits32` | 32 Bits/Channel | Image › Mode | `{}` | ✅ |
| `image.mode.bits8` | 8 Bits/Channel | Image › Mode | `{}` | ✅ |
| `image.mode.cmyk` | CMYK Color | Image › Mode | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation\|absolute"="relative","bpc":bool=true}` | ✅ |
| `image.mode.colorTable` | Color Table… | Image › Mode | `{"table":"custom\|blackBody\|grayscale\|spectrum\|systemMac\|systemWindows\|web"="custom","colors":json,"entries":json,"transparent":json} (colors: ["#rrggbb", …]; entries: {"index": "#rrggbb"}; transparent: index\|null)` | ✅ |
| `image.mode.duotone` | Duotone… | Image › Mode | `{"type":"duotone\|monotone\|tritone\|quadtone"="duotone","inks":json} (inks: [{"name","color":"#rrggbb","curve":[[in,out],…] in 0..100}, …])` | ✅ |
| `image.mode.grayscale` | Grayscale | Image › Mode | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation\|absolute"="relative","bpc":bool=true}` | ✅ |
| `image.mode.indexedColor` | Indexed Color… | Image › Mode | `{"palette":"selective\|perceptual\|adaptive\|exact\|systemMac\|systemWindows\|web\|uniform"="selective","colors":2..256=256,"forced":"blackWhite\|none\|primaries\|web"="blackWhite","transparency":bool=true,"dither":"diffusion\|none\|pattern\|noise"="diffusion","amount":0..100=75} (flattens)` | ✅ |
| `image.mode.lab` | Lab Color | Image › Mode | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation\|absolute"="relative","bpc":bool=true}` | ✅ |
| `image.mode.multichannel` | Multichannel | Image › Mode | `{} (flattens; RGB → Cyan/Magenta/Yellow, CMYK → Cyan/Magenta/Yellow/Black, Lab → Alpha 1–3, Grayscale → Black, Duotone → its inks)` | ✅ |
| `image.mode.rgb` | RGB Color | Image › Mode | `{"profile":"<builtin id>\|working\|/path/to/profile.icc"=working,"intent":"perceptual\|relative\|saturation\|absolute"="relative","bpc":bool=true}` | ✅ |
| `image.revealAll` | Reveal All | Image | `{}` | ✅ |
| `image.rotation.arbitrary` | Arbitrary… | Image › Image Rotation | `{"angle":-359.99..359.99=0,"direction":"cw\|ccw"="cw","interpolation":"bicubic\|bilinear\|nearest"="bicubic"}` | ✅ |
| `image.trap` | Trap… | Image | `{width:px>=1=1} → {trapped,width}: spread inks at colour edges (CMYK only)` | ✅ |
| `image.trim` | Trim… | Image | `{"basedOn":"transparent\|topLeft\|bottomRight"="transparent","top":bool=true,"bottom":bool=true,"left":bool=true,"right":bool=true}` | ✅ |
| `image.variables.dataSets` | Data Sets… | Image › Variables | `{dataSets:[{name, values:[{variable, kind:visibility\|text\|pixels, value}]}], append?} → {defs,dataSets,active}` | ✅ |
| `image.variables.define` | Define… | Image › Variables | `{defs:[{name, layer:id, type:visibility\|textReplacement\|pixelReplacement, method?:fit\|fill\|asIs\|conform, align?, clip?}]} → {defs,dataSets,active}` | ✅ |

<a id="shape"></a>
## Shape & SVG — الأشكال المتجهة (10)

أوامر `shape.*` — منها `shape.importSvg` الذي يحوّل SVG إلى طبقات أشكال متجهة (يُمرَّر نص الـ SVG نفسه، فيعمل في الأتمتة).

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `shape.create` | New Shape Layer | Layer › New | `{"kind":"rect\|roundedRect\|ellipse\|polygon\|star\|line\|path"="rect","rect":[x,y,w,h] (rect/roundedRect/ellipse/polygon/star),"radii":[tl,tr,br,bl]\|r (roundedRect=10),"sides":3..100=5,"starRatio":0..1 (star=0.5),"from":[x,y],"to":[x,y],"weight":px=1 (line),"path":{…} (kind path),"fill":"#rrggbb"\|[r,g,b,a]\|{"gradient":{"stops":[[t,"#hex"]],"angle":deg,"scale":%,"style":"linear\|radial\|angle\|reflected\|diamond","reverse":bool}}\|{"pattern":name}\|null (no fill)=foreground,"stroke":{"width":px,"color":"#rrggbb"\|fill,"opacity":0..100,"align":"inside\|center\|outside","cap":"butt\|round\|square","join":"miter\|round\|bevel","miterLimit":n,"dashes":[multiples of width],"dashOffset":n}\|null=none,"name":str?,"addTo":layerId? + "op":"combine\|subtract\|intersect\|exclude" (append to an existing shape layer)} → shape.info. path: {"subpaths":[{"closed":bool=true,"op":"combine\|subtract\|intersect\|exclude","knots":[[x,y] \| {"anchor":[x,y],"in":[x,y],"out":[x,y],"smooth":bool}]}],"fillRule":"nonzero\|evenodd","inverted":bool}` | ✅ |
| `shape.edit` | Edit Shape | — | `{"layer":id?,"path":{…}? (replaces; drops live shape),"kind":str?,"rect":[x,y,w,h]?,"radii":[tl,tr,br,bl]\|r?,"sides":n?,"starRatio":r?,"from":[x,y]?,"to":[x,y]?,"weight":px? (live-shape params regenerate the path),"move":[dx,dy]?,"transform":[a,b,c,d,e,f]?,"op":"combine\|…"? + "subpath":index? (default all but the first),"fillRule":"nonzero\|evenodd"?,"fill":"#rrggbb"\|[r,g,b,a]\|{"gradient":{"stops":[[t,"#hex"]],"angle":deg,"scale":%,"style":"linear\|radial\|angle\|reflected\|diamond","reverse":bool}}\|{"pattern":name}\|null (no fill)?,"stroke":{"width":px,"color":"#rrggbb"\|fill,"opacity":0..100,"align":"inside\|center\|outside","cap":"butt\|round\|square","join":"miter\|round\|bevel","miterLimit":n,"dashes":[multiples of width],"dashOffset":n}\|null? (merged into the current stroke),"name":str?} → shape.info` | ✅ |
| `shape.importSvg` | Import SVG as Shapes | Layer › New | `{"svg":"<svg…>" (markup),"rect":[x,y,w,h]? (none: SVG units 1:1 at 0,0),"fit":"contain\|cover\|stretch\|none"="contain","align":"left\|center\|right"="center","valign":"top\|middle\|bottom"="middle","name":str?} → {layer, size, scale, offset, bounds:[x,y,w,h], shapes, pixels, warnings}. Plain fills/strokes become shape layers; gradients, clip-paths, masks, filters and images become pixel layers; <text> is skipped (outline it)` | ✅ |
| `shape.info` | Shape Layer Info | — | `{"layer":id?} → {layer,name,kind,path,fill,stroke,live,bounds:[x,y,w,h]}` | ✅ |
| `shape.presets.edit` | Edit Shape Presets | — | `{"action":"rename\|delete\|move\|newGroup\|renameGroup\|deleteGroup","preset":name\|[names] (rename/delete/move),"group":name? (narrows the lookup; the group for renameGroup/deleteGroup),"name":str (rename: new name; newGroup/renameGroup: group name),"to":group (move),"index":n? (move)}` | ✅ |
| `shape.presets.list` | Shape Presets | — | `{} → {groups:[{name,shapes:[{name,subpaths}]}]}` | ✅ |
| `shape.presets.new` | New Shape Preset | — | `{"name":str="Shape","group":name?,"path":{…path}\|"M x y L …" (preset path language)\|"work"\|saved path name? (default: work path, active shape layer or vector mask)}` | ✅ |
| `shape.presets.place` | Place Custom Shape | — | `{"preset":name,"group":name?,"rect":[x,y,w,h]? (default: centred, half the canvas),"keepAspect":bool=true,"fill":…?=foreground,"stroke":…?,"name":str?,"addTo":layerId?,"op":"combine\|subtract\|intersect\|exclude"?} → shape.info (Custom Shape tool / Shapes panel; fill and stroke as in shape.create)` | ✅ |
| `shape.presets.reset` | Restore Default Shapes | — | `{"append":bool=false}` | ✅ |
| `shape.rasterize` | Rasterize Shape | Layer › Rasterize | `{"layer":id?}` | ✅ |

<a id="export"></a>
## Export — التصدير (11)

أوامر `file.export.*`. في MCP: `doc_save` / `doc_export` (الامتداد يحدد الصيغة: pcraft, psd, png, jpg, tif, webp…).

| الأمر | الاسم | القائمة | المعاملات | MCP |
|---|---|---|---|---|
| `file.export.artboardsToFiles` | Artboards to Files… | File › Export | `{"dir":folder,"format":"png\|jpg\|psd\|tiff\|…"="png","prefix":str=document name ("" = none),"artboards":[id]? (default all),"quality":0..12?} → {files}` | ⛔ |
| `file.export.artboardsToPdf` | Artboards to PDF… | File › Export | `{"path":str (.pdf),"artboards":[id]?,"quality":0..12=10} → {path, pages} (one raster page per board)` | ⛔ |
| `file.export.colorLookupTables` | Color Lookup Tables… | File › Export | `{"path":str? (.cube; omit to return the text),"size":2..256=33,"title":str?}` | ⛔ |
| `file.export.dataSetsAsFiles` | Data Sets as Files… | File › Export | `{dir, format?:png, dataSets?[names], naming?:"{name}\|{index}\|{document}"} → {files,count}: apply each data set and export the flattened document` | ⛔ |
| `file.export.exportPreferences` | Export Preferences… | File › Export | `{"quickExportFormat":"png\|jpg\|gif\|webp"?,"quickExportLocation":"ask\|sameFolder"?,"jpegQuality":1..100?,"metadata":"none\|copyright\|all"?,"convertToSrgb":bool?} → {values}` | ✅ |
| `file.export.layerCompsToFiles` | Layer Comps to Files… | File › Export | `{"dir":folder,"format":"png\|jpg\|psd\|tiff\|…"="png","prefix":str=document name,"selectedOnly":bool=false (only the last applied comp),"comps":[id]?,"quality":0..12?} → {files}` | ⛔ |
| `file.export.layersToFiles` | Layers to Files… | File › Export | `{"dir":folder,"format":"png\|jpg\|psd\|tiff\|…"="png","prefix":str=document name,"visibleOnly":bool=true,"quality":0..12?} → {files}` | ⛔ |
| `file.export.pathsToIllustrator` | Paths to Illustrator… | File › Export | `{"path":str? (.ai; omit to return the text),"paths":"all\|work\|<path name>"="all"} → {path, paths}` | ⛔ |
| `file.export.quickExport` | Quick Export | — | `{"path":str? (required unless Export Preferences › Location is "sameFolder" and the document is saved)} → {path, format, bytes}` | ⛔ |
| `file.export.renderVideo` | Render Video… | File › Export | `{} → {}` | ⛔ |
| `file.export.saveForWebLegacy` | Save for Web (Legacy)… | File › Export | `{"preset":"GIF 128 Dithered\|JPEG High\|PNG-24\|…"?,"format":"gif\|png8\|png24\|jpeg\|wbmp"="png24","palette":"perceptual\|selective\|adaptive\|restrictive\|exact\|systemMac\|systemWindows\|uniform"="selective","colors":2..256=256,"dither":"none\|diffusion\|pattern\|noise"="diffusion","ditherAmount":0..100=88,"transparency":bool=true,"matte":"#rrggbb\|none"="#ffffff","interlaced":bool=false,"webSnap":0..100=0,"quality":0..100=60,"progressive":bool=false,"optimized":bool=true,"embedIcc":bool=false,"metadata":"none\|copyright\|copyrightAndContact\|all"="copyright","convertToSrgb":bool=true,"width"\|"height"\|"percent"? (image size),"resample":"bicubic\|bilinear\|nearest"?,"path":file? (whole image),"dir":folder? (one file per slice in images/),"html":bool=false,"slices":"all\|user"="all","numbers":[n]?} → no path/dir: {bytes,width,height,colors} estimate; else {files, html, bytes}` | ⛔ |
