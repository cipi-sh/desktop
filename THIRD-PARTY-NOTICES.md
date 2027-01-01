# Third-party notices

Cipi for desktop is MIT licensed (see [LICENSE](LICENSE)). It contains work by
others, under the licences below.

## Yerd

The local environment (the daemon `cipid`, the `cipi-local` command, the helper
programs, most of the crates in `crates/` and the pages of the Local area) began
as a copy of [Yerd](https://github.com/forjedio/yerd) by Forjed, and is modified
since. The PHP builds, the PHP extensions and most of the services it installs
are downloaded from Forjed's public releases: `forjedio/yerd-php`,
`forjedio/yerd-php-ext` and `forjedio/yerd-services`.

Copyright (c) 2026 Forjed

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Typefaces

Schibsted Grotesk and JetBrains Mono are bundled under the SIL Open Font License
1.1. The licences are in `crates/cipi-proxy/assets/gate/fonts/`.

## Word list

The passphrases of the generator are made of the EFF large word list, by the
Electronic Frontier Foundation (<https://www.eff.org/dice>), under the Creative
Commons Attribution 3.0 United States License
(<https://creativecommons.org/licenses/by/3.0/us/>). It is in
`crates/cipi-vault/src/words.txt`.

## Pictures

The background of a picture is removed with **U²-Net** (small), by Xuebin Qin and
others (<https://github.com/xuebinqin/U-2-Net>), under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). It is not in the
app: Cipi downloads it from the releases of [rembg](https://github.com/danielgatis/rembg)
the first time it is needed.

JPEG files are written by `jpeg-encoder`: this software is based in part on the work of
the Independent JPEG Group.

WebP files are written by **libwebp**. Copyright (c) 2010, Google Inc. All rights
reserved. AVIF files are written by **ravif**, Copyright (c) 2020, Kornel, and **rav1e**,
Copyright (c) 2017-2023, the rav1e contributors. All rights reserved.
Each is under these terms:

Redistribution and use in source and binary forms, with or without modification, are
permitted provided that the following conditions are met:

- Redistributions of source code must retain the above copyright notice, this list of
  conditions and the following disclaimer.
- Redistributions in binary form must reproduce the above copyright notice, this list of
  conditions and the following disclaimer in the documentation and/or other materials
  provided with the distribution.
- For libwebp and ravif: neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from this software
  without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL
THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT
OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR
TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
