# FaithDent tooth check

Two devices: the first one shows the picture, has all the buttons and runs the AI; the phone is the camera (QR code).
Screening aid, not a diagnosis.

Home page: three cards. Upload an oral photo (AI check with the ADA CCS stage), Connect two devices (live view), Check progression (open the ZIP of the first visit, then add a new photo by upload or with two devices).

- No server and no monthly cost: every file here is static. It works on GitHub Pages, a Hugging Face Static Space or any https host.
- Photos go directly between the two devices and are never uploaded to a website.
- `js/config.js`: public message services that help the two devices find each other. One working address is enough.
- `models/`: teeth (`yolo_teeth`) and the caries models of the menu "AI model" (`js/models.js`): `lesion_cam` (mnv3, with Grad-CAM), `mnv4`, `convnex`, `convnex_stage` (stage model of the hidden option convnextcomb). A new visitor gets `DEFAULT_MODEL` (convnext). An option stays grey until its files are there. The ConvNeXtV2 starting weights are CC BY-NC 4.0: non-commercial use only.
- A change between visits counts only above 9.2 percentage points (`js/geometry.js`). This limit was measured with an earlier model, not with mnv4 or convnex.

GitHub Pages: Settings -> Pages -> Deploy from a branch -> main, / (root).

Fonts in `vendor/fonts/`: Manrope and Instrument Serif, SIL Open Font License.

The hidden words `faithlab-web` (in the ZIP file) and `faithlab/` (in the connection) are the old name. They stay, so that earlier ZIP files still open.
