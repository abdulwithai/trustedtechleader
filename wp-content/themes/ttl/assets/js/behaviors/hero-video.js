/*
 * Behavior: looping hero videos. Port of src/components/industries/HeroVideo.tsx (.ind-media__video)
 * and src/components/service-detail/ServiceHeroMedia.tsx (.svc-media__video; no such video in the current build).
 * Muted looping video plays unless the visitor prefers reduced motion; then it is paused and the poster stays.
 * Re-checked when the reduced-motion preference changes. A blocked autoplay leaves the poster visible.
 */
(function () {
  'use strict';

  var SELECTOR = 'video.ind-media__video, video.svc-media__video';

  function init() {
    if (!window.matchMedia) return;
    var query = window.matchMedia('(prefers-reduced-motion: reduce)');
    var videos = document.querySelectorAll(SELECTOR);

    for (var i = 0; i < videos.length; i++) {
      (function (video) {
        video.muted = true;

        function sync() {
          if (query.matches) {
            video.pause();
            return;
          }
          var p = video.play();
          if (p && typeof p.catch === 'function') p.catch(function () { /* autoplay blocked: poster stays */ });
        }

        sync();
        if (query.addEventListener) query.addEventListener('change', sync);
        else if (query.addListener) query.addListener(sync);
      })(videos[i]);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
