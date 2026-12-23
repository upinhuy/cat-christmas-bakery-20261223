# Miaow's Bakery — A Cat Secretly Running a Christmas Bakery

[![make.fun](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
[![rank](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/upinhuy/cat-christmas-bakery-20261223/rank.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
[![reward](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/upinhuy/cat-christmas-bakery-20261223/reward.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)

An original picture of a cat secretly running a Christmas bakery, drawn by a
program: `main.ts` (Node 22, standard library only) renders a warm storybook
illustration and writes it to `/output/entry.png` (1024×1024 PNG).

Built for the [make.fun "A Cat Secretly Running a Christmas Bakery: Picture
Contest" bounty](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
— use referral code `hv9zk8y5` when you join make.fun.

## The picture

A ginger tabby in a chef's hat that's a size too big and a flour-dusted
apron stands behind the bakery counter, caught mid-bake: one paw on the
rolling pin, the other raised with a wooden spoon, wide eyes on the viewer —
humans away, the cat in charge. Around him: a glowing oven with a loaf
rising, gingerbread men and mince pies on the shelves, candy canes, a
Christmas wreath, string lights, and a snowy window. A chalkboard on the
counter reads "MIAOW'S BAKERY — OPEN! HUMANS AWAY — SHHH... THE CAT IS
BAKING", a note on the oven says "GONE FOR MILK", and a tiny mouse in an
apron — the cat's secret helper — peeks out from behind the flour sack.

## Run it

```sh
node main.ts
# writes /output/entry.png (1024x1024, under 1 MiB)
```

No dependencies, no network, no external files: the renderer, the 5×7
bitmap font for the sign lettering, and the PNG encoder are all in `main.ts`.
