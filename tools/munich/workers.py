"""
Spreads long work over all cores. Every piece gets a process of its own, which shares the memory of this one, and lies on disk when it is done: a run that was stopped goes on where it was, and a piece whose
process was killed, mostly for lack of memory, is done again.
"""
import gc
import hashlib
import os
import pickle
import shutil
from multiprocessing import connection, get_context

from area import CACHE

FORK = get_context('fork')
# So often a piece is tried before the whole run gives up.
TRIES = 3


def _piece(work, tasks, place):
    with open(place + '.part', 'wb') as file:
        pickle.dump([work(task) for task in tasks], file, protocol=pickle.HIGHEST_PROTOCOL)
    os.replace(place + '.part', place)


def run(jobs, most=None):
    """Runs many jobs, (function, arguments) each, a few at a time and each in a process of its own. Yields the number of each one that is done."""
    waiting, running, tries = list(range(len(jobs))), {}, {}
    most = most or int(os.environ.get('WORKERS', 4))
    gc.collect()
    gc.freeze()
    try:
        while waiting or running:
            while waiting and len(running) < most:
                number = waiting.pop(0)
                process = FORK.Process(target=jobs[number][0], args=jobs[number][1])
                process.start()
                running[process.sentinel] = number, process
            for sentinel in connection.wait(list(running)):
                number, process = running.pop(sentinel)
                process.join()
                if process.exitcode == 0:
                    yield number
                    continue
                tries[number] = tries.get(number, 0) + 1
                print(f'job {number} ended with {process.exitcode}, again', flush=True)
                if tries[number] == TRIES:
                    raise RuntimeError(f'job {number} failed {TRIES} times')
                waiting.append(number)
    finally:
        for _, process in running.values():
            process.terminate()


def spread(name, work, tasks, inputs, pieces=96):
    """work(task) for every task, in the order of the tasks. If one of the files in `inputs` is another one than last time, all is worked out anew."""
    state = [(os.path.basename(path), os.stat(path).st_size, os.stat(path).st_mtime_ns) for path in inputs]
    folder = os.path.join(CACHE, f'{name}-{hashlib.sha1(repr((state, len(tasks))).encode()).hexdigest()[:10]}')
    for old in os.listdir(CACHE):
        if old.startswith(f'{name}-') and os.path.isdir(os.path.join(CACHE, old)) and old != os.path.basename(folder):
            shutil.rmtree(os.path.join(CACHE, old))
    os.makedirs(folder, exist_ok=True)
    pieces = min(pieces, len(tasks))
    places = [os.path.join(folder, f'{k}.pickle') for k in range(pieces)]
    # Neighbours stay together, as they need the same photos.
    limits = [len(tasks) * k // max(pieces, 1) for k in range(pieces + 1)]
    todo = [k for k in range(pieces) if not os.path.exists(places[k])]
    if len(todo) < pieces:
        print(f'{pieces - len(todo)} of {pieces} pieces were there already', flush=True)
    for done, _ in enumerate(run([(_piece, (work, tasks[limits[k]:limits[k + 1]], places[k])) for k in todo]), 1):
        if done % max(len(todo) // 8, 1) == 0:
            print(f'{name}: {done} of {len(todo)}', flush=True)
    result = []
    for place in places:
        with open(place, 'rb') as file:
            result += pickle.load(file)
    return result
