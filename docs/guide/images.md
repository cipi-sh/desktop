# Images

The **Images** area edits pictures and makes them lighter: for a page that loads faster, a product without its background, an icon for the site. The pictures never leave your computer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/images-dark.png">
  <img src="../screenshots/images-light.png" alt="A mug without its background, in the image editor">
</picture>

## Open one

Drop a picture on the page, paste it, or choose it. A picture of a site opens from **In your sites**, or from the [files of the site](site-page.md#the-code) with **Edit the image**.

It reads PNG, JPEG, WebP, GIF, SVG, ICO and BMP, and also AVIF, HEIC and TIFF where the system does.

## Edit it

| | |
|---|---|
| **Adjust** | **Enhance it** sets everything by itself. Or brightness, contrast, highlights, shadows, saturation, warmth, tint, hue, sharpness and blur, one by one |
| **Effects** | looks such as black and white, sepia, film or two colours; a colour over everything; vignette, grain, pixels |
| **Crop** | free or in a shape, such as a square or the preview of a link; turn, mirror, tilt; cut the empty edges |
| **Cut out** | the background, a colour, or what you choose with a brush; opacity; round corners; a colour behind |

Nothing is lost while you work: every step can be undone, and the file changes only when you save. Keep **Before** pressed to see how it was.

### Remove the background

**Remove the background** finds the subject by itself, in a few seconds. The first time it downloads what it needs, 4.4 MB. Correct the edges with **Erase** and **Bring back**.

For a logo on white, **Take away the white around** is more exact.

## Save it

Choose the kind of file, and the page shows at once what it weighs and how it looks.

| | |
|---|---|
| **WebP** | small, and every browser reads it |
| **AVIF** | the smallest. It takes a few seconds |
| **JPEG** | for e-mails and old programs. Nothing in it is transparent |
| **PNG** | for screens and drawings |
| **ICO** | the icon of a site, at 16, 32 and 48 |

At **quality** 100, WebP and PNG keep every pixel as it is.

- **Smaller copies for phones** makes the picture at 640 and 1280 too. **Copy the tag** gives the `<img>` that uses them.
- With the same name, the new file takes the place of the original, which goes to the trash.
- With another one, **Use it in place of** the original changes its name in the code of the site as well. You see which files.

> WordPress keeps the names of its uploads in the database. Save those as the same kind of file.

## Make many lighter

The page of a site lists its pictures with the heaviest first. **Make the heavy ones lighter** takes those over 300 KB; or choose some, or drop a folder on **Many at once**.

Say the kind of file and the longest side, and where to put them: beside the originals, in their place, or in another folder. What would not get smaller is left as it is. The smaller sizes that WordPress makes of each picture are not in the list, unless you ask.
