"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Button from "@mui/material/Button";
import type { AppLocale } from "@/config/locales";
import { PRIMARY_SERVER } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { moveReleaseUrls } from "@/lib/assets/release";
import { replaceUrl } from "@/lib/browser/history";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import type { MusicViewModel } from "@/lib/music/data";
import { useSongTitle } from "@/lib/music/title-preference";
import { getRoutePathById } from "@/lib/route/registry";
import { entityServer, type ServerFaceted } from "@/lib/servers/facets";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";
import MusicSelectDialog from "@/components/music/MusicSelectDialog";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import PuzzleStage, { type PuzzleOverlayMode } from "@/components/song-puzzle/PuzzleStage";
import PuzzleControls from "@/components/song-puzzle/PuzzleControls";
import PuzzleMetaCard from "@/components/song-puzzle/PuzzleMetaCard";
import PuzzleStepList from "@/components/song-puzzle/PuzzleStepList";
import { fetchPuzzleIndex, fetchPuzzleSolution } from "@/lib/song-puzzle/client";
import { getBoardAtStep, isPuzzleSolved } from "@/lib/song-puzzle/math";
import type { SlidePuzzleIndexItem, SlidePuzzleSolution } from "@/lib/song-puzzle/types";

interface Props {
  locale: AppLocale;
  songs: ServerFaceted<MusicViewModel>[];
}

const SPEED_TO_DURATION: Record<number, number> = {
  0.5: 500,
  1: 320,
  2: 160,
  4: 80,
};

export default function SongPuzzleTool({ locale, songs: allSongs }: Props) {
  const songs = useMemo(
    () => allSongs.map((song) => moveReleaseUrls(song, entityServer(song, PRIMARY_SERVER))),
    [allSongs],
  );

  const [puzzleIndex, setPuzzleIndex] = useState<SlidePuzzleIndexItem[]>([]);
  const [indexLoaded, setIndexLoaded] = useState(false);
  const [indexError, setIndexError] = useState<string | null>(null);

  const [selectedMusicId, setSelectedMusicId] = useState<number | null>(null);
  const [selectedGrid, setSelectedGrid] = useState<number>(3);
  const [solution, setSolution] = useState<SlidePuzzleSolution | null>(null);
  const [loadingSolution, setLoadingSolution] = useState<boolean>(false);
  const [solutionError, setSolutionError] = useState<string | null>(null);

  const [currentStep, setCurrentStep] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [overlayMode, setOverlayMode] = useState<PuzzleOverlayMode>("numbered");

  const [dialogOpen, setDialogOpen] = useState<boolean>(false);
  const [restoredFromUrl, setRestoredFromUrl] = useState<boolean>(false);

  const { showSpoiler, now } = useSpoilerSetting();
  const [retry, setRetry] = useState(0);

  const loadIndex = useCallback((force = false) => {
    setIndexError(null);
    fetchPuzzleIndex(force ? { force: true } : undefined)
      .then((items) => {
        setPuzzleIndex(items);
        setIndexLoaded(true);
      })
      .catch((err) => {
        setIndexError(err instanceof Error ? err.message : String(err));
        setIndexLoaded(true);
      });
  }, []);

  useEffect(() => {
    loadIndex();
  }, [loadIndex]);

  const availableMusicIds = useMemo(() => new Set(puzzleIndex.map((item) => item.musicId)), [puzzleIndex]);

  const availableSongs = useMemo(() => {
    return songs.filter((s) => availableMusicIds.has(s.id));
  }, [songs, availableMusicIds]);

  useEffect(() => {
    if (!indexLoaded || restoredFromUrl) return;

    const params = new URLSearchParams(window.location.search);
    const musicParam = params.get("music");
    const gridParam = params.get("grid");
    const stepParam = params.get("step");

    let initialMusicId: number | null = null;
    if (musicParam) {
      const parsed = parseInt(musicParam, 10);
      if (availableMusicIds.has(parsed)) initialMusicId = parsed;
    }
    if (initialMusicId === null && availableSongs.length > 0) {
      const nonSpoiler = availableSongs.find((s) => showSpoiler || !isSpoiler(s.startAt, now));
      initialMusicId = nonSpoiler?.id ?? availableSongs[0]?.id ?? null;
    }

    let initialGrid = 3;
    if (gridParam) {
      const parsedG = parseInt(gridParam, 10);
      if (parsedG >= 3 && parsedG <= 8) initialGrid = parsedG;
    }

    let initialStep = 0;
    if (stepParam) {
      const parsedS = parseInt(stepParam, 10);
      if (!isNaN(parsedS) && parsedS >= 0) initialStep = parsedS;
    }

    setSelectedMusicId(initialMusicId);
    setSelectedGrid(initialGrid);
    setCurrentStep(initialStep);
    setRestoredFromUrl(true);
  }, [indexLoaded, availableMusicIds, availableSongs, restoredFromUrl, showSpoiler, now]);

  const availableGridsForSelected = useMemo(() => {
    if (!selectedMusicId) return [];
    return puzzleIndex
      .filter((item) => item.musicId === selectedMusicId)
      .map((item) => item.grid)
      .sort((a, b) => a - b);
  }, [puzzleIndex, selectedMusicId]);

  useEffect(() => {
    if (
      availableGridsForSelected.length > 0 &&
      !availableGridsForSelected.includes(selectedGrid)
    ) {
      setSelectedGrid(availableGridsForSelected[0] ?? 3);
      setCurrentStep(0);
      setIsPlaying(false);
    }
  }, [availableGridsForSelected, selectedGrid]);

  useEffect(() => {
    if (!selectedMusicId || !selectedGrid) return;
    let active = true;
    setLoadingSolution(true);
    setSolution(null);
    setSolutionError(null);
    setIsPlaying(false);

    fetchPuzzleSolution(selectedMusicId, selectedGrid)
      .then((sol) => {
        if (!active) return;
        setSolution(sol);
        setLoadingSolution(false);
        setCurrentStep((prev) => {
          if (!sol) return 0;
          return Math.min(prev, sol.steps.length);
        });
      })
      .catch((err) => {
        if (!active) return;
        setSolutionError(err instanceof Error ? err.message : String(err));
        setLoadingSolution(false);
      });

    return () => {
      active = false;
    };
  }, [selectedMusicId, selectedGrid, retry]);

  // Autoplay would exceed the browser limit for replaceState.
  useEffect(() => {
    if (!restoredFromUrl || !selectedMusicId || isPlaying) return;
    const url = new URL(window.location.href);
    url.searchParams.set("music", String(selectedMusicId));
    url.searchParams.set("grid", String(selectedGrid));
    if (currentStep > 0) {
      url.searchParams.set("step", String(currentStep));
    } else {
      url.searchParams.delete("step");
    }
    replaceUrl(`${url.pathname}${url.search}`);
  }, [restoredFromUrl, selectedMusicId, selectedGrid, currentStep, isPlaying]);

  useEffect(() => {
    if (!isPlaying || !solution) return;
    const timer = setInterval(() => {
      setCurrentStep((value) => Math.min(value + 1, solution.steps.length));
    }, SPEED_TO_DURATION[speed] ?? 320);
    return () => clearInterval(timer);
  }, [isPlaying, solution, speed]);

  useEffect(() => {
    if (solution && currentStep >= solution.steps.length) setIsPlaying(false);
  }, [solution, currentStep]);

  const selectedSong = useMemo(
    () => songs.find((s) => s.id === selectedMusicId) ?? null,
    [songs, selectedMusicId],
  );

  const getSongTitle = useSongTitle();
  const songTitle = selectedSong ? getSongTitle(selectedSong) : "";

  const currentIndexItem = useMemo(() => {
    return (
      puzzleIndex.find(
        (item) => item.musicId === selectedMusicId && item.grid === selectedGrid,
      ) ?? null
    );
  }, [puzzleIndex, selectedMusicId, selectedGrid]);

  const totalSteps = solution?.steps.length ?? 0;

  const currentBoard = useMemo(() => {
    if (!solution) return [];
    return getBoardAtStep(solution, currentStep);
  }, [solution, currentStep]);

  const isSolved = useMemo(() => {
    if (!solution || currentBoard.length === 0) return false;
    return isPuzzleSolved(currentBoard, solution.meta.goal);
  }, [solution, currentBoard]);

  const lastStep = useMemo(() => {
    if (!solution || currentStep <= 0) return null;
    return solution.steps[currentStep - 1] ?? null;
  }, [solution, currentStep]);

  const handlePlayPause = useCallback(() => {
    if (currentStep >= totalSteps) {
      setCurrentStep(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((prev) => !prev);
    }
  }, [currentStep, totalSteps]);

  const handleSeek = (step: number) => {
    setIsPlaying(false);
    setCurrentStep(step);
  };

  const isUnreleased = Boolean(selectedSong?.startAt && isSpoiler(selectedSong.startAt, now));

  if (indexError) {
    return (
      <div className="paper flex flex-col items-center justify-center gap-2 p-4 text-center" role="alert">
        <p className="text-sm text-muted">{indexError}</p>
        <Button variant="contained" onClick={() => loadIndex(true)}>
          {t(locale, "songPuzzle.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {selectedSong && (
        <div className="paper flex flex-wrap items-center justify-between gap-2 p-2 sm:px-4">
          <div className="flex min-w-0 flex-1 basis-44 items-center gap-2">
            <img
              className="size-12 shrink-0 rounded-[2px] bg-subtle object-cover"
              src={selectedSong.jacketUrl}
              alt=""
            />
            <div className="min-w-0">
              <a
                href={localizePath(`${getRoutePathById("music")}/${selectedSong.id}`, locale)}
                className="block truncate text-subtitle text-ink hover:text-primary"
              >
                {songTitle}
              </a>
              <div className="mt-1 flex min-w-0 items-center gap-1.5 text-caption text-muted">
                {selectedSong.bandId > 0 && (
                  <img
                    className="h-4 w-auto shrink-0 object-contain"
                    src={getBandSmallIconUrl(selectedSong.bandId)}
                    alt=""
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{selectedSong.bandName}</span>
              </div>
            </div>
          </div>

          <Button variant="outlined" onClick={() => setDialogOpen(true)}>
            {t(locale, "songPuzzle.changeSong")}
          </Button>
        </div>
      )}

      {!showSpoiler && isUnreleased ? (
        <SpoilerNotice locale={locale} />
      ) : (
        <div className="grid min-w-0 items-start gap-2 lg:grid-cols-[minmax(0,500px)_minmax(0,1fr)] lg:gap-4">
          <div className="flex min-w-0 justify-center">
            {selectedSong && solution && currentBoard.length > 0 ? (
              <PuzzleStage
                jacketUrl={selectedSong.jacketUrl}
                grid={selectedGrid}
                board={currentBoard}
                goal={solution.meta.goal}
                isSolved={isSolved}
                overlayMode={overlayMode}
                lastStep={lastStep}
              />
            ) : (
              <div className="flex aspect-square w-full max-w-[500px] flex-col items-center justify-center gap-2 rounded-[2px] bg-subtle p-4 text-center text-muted" role="status">
                {!indexLoaded || loadingSolution ? (
                  <span>{t(locale, "songPuzzle.loading")}</span>
                ) : solutionError ? (
                  <>
                    <span className="text-error">{solutionError}</span>
                    <Button variant="outlined" size="small" onClick={() => setRetry((n) => n + 1)}>
                      {t(locale, "songPuzzle.retry")}
                    </Button>
                  </>
                ) : (
                  <span>{t(locale, "songPuzzle.emptySelection")}</span>
                )}
              </div>
            )}
          </div>

          <div className="paper min-w-0 divide-y divide-divider">
            <PuzzleMetaCard
              locale={locale}
              currentGrid={selectedGrid}
              availableGrids={availableGridsForSelected}
              meta={solution?.meta ?? currentIndexItem}
              onGridChange={(g) => {
                setSelectedGrid(g);
                setCurrentStep(0);
                setIsPlaying(false);
              }}
            />

            <PuzzleControls
              locale={locale}
              currentStep={currentStep}
              totalSteps={totalSteps}
              isPlaying={isPlaying}
              speed={speed}
              overlayMode={overlayMode}
              onPlayPause={handlePlayPause}
              onSeek={handleSeek}
              onSpeedChange={setSpeed}
              onOverlayModeChange={setOverlayMode}
            />

            {solution && solution.steps.length > 0 && (
              <PuzzleStepList
                locale={locale}
                grid={selectedGrid}
                steps={solution.steps}
                currentStep={currentStep}
                onSelectStep={handleSeek}
              />
            )}
          </div>
        </div>
      )}

      <MusicSelectDialog
        locale={locale}
        songs={availableSongs}
        open={dialogOpen}
        songOnly
        onClose={() => setDialogOpen(false)}
        onSelect={(selection) => {
          setSelectedMusicId(selection.song.id);
          setCurrentStep(0);
          setIsPlaying(false);
          setDialogOpen(false);
        }}
        current={selectedMusicId ? { musicId: selectedMusicId, difficulty: "expert" } : null}
        title={t(locale, "songPuzzle.chooseSong")}
      />
    </div>
  );
}
