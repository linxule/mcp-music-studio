/** @file `/film`: when the film does not come, the page says so, and where else it is. */
const film = document.querySelector("video")!, trouble = document.getElementById("trouble")!;
const look = () => { trouble.hidden = !film.error; };
film.addEventListener("error", look);
film.addEventListener("loadedmetadata", look);
look();
